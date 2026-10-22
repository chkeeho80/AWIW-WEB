import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { createDirectorMcpAudioMeasurementReceipts, directorMcpAudioMeasurementReferenceSchema } from '../backend/director-mcp-audio-measurement-receipts.mjs';

const revision = 'a'.repeat(64), source = { kind: 'video-audio', assetId: 'video_one' }, range = { start: 0, end: 3 };
const result = () => ({ kind: 'signal-measurement', schemaVersion: 1, methodVersion: 'director-audio-signal-v1', source,
  sourceRevision: revision, range, observer: { tool: 'ffmpeg', version: 'fixture-7', sha256: 'b'.repeat(64) },
  coverage: { sampleRate: 22050, sampleStart: 0, sampleEnd: 66150, expectedSamples: 66150, decodedSamples: 66150,
    decodedDuration: 3, complete: true, clock: 'decoded-audio-first-sample', interval: 'half-open', requestedStartSeconds: 0 },
  loudness: { integratedLufs: -23.7, samplePeakDbfs: -6.46, truePeakDbfs: null },
  silence: { intervals: [{ start: 0, end: .1, duration: .1 }] }, clipping: { possible: false, clippedSampleCount: null },
  completed: false, audioAcceptancePolicy: 'pending-owner-review' });
function fixture(t) {
  const db = new DatabaseSync(':memory:'); t.after(() => db.close());
  const owner = createDirectorMcpAudioMeasurementReceipts({ db });
  const issued = owner.issue({ projectId: 'film_one', environmentId: 'env', source, sourceRevision: revision, range, result: result(), actor: null });
  const { receiptId, resultDigest } = issued.measurementReceipt;
  const observation = { kind: 'signal-measurement', sourceRevision: revision, range, observer: { tool: 'ffmpeg', version: 'fixture-7' },
    coverage: 'complete', timing: { unit: 'samples', accuracy: 'measured', sampleRate: 22050 },
    measurementReference: { receiptId, resultDigest, source, sourceRevision: revision, range,
      quotedValues: [{ path: 'loudness.integratedLufs', value: -23.7 }, { path: 'clipping.possible', value: false }, { path: 'loudness.truePeakDbfs', value: null }] } };
  return { db, owner, issued, observation, verify: (next = observation, fields = {}) => owner.verify({ projectId: 'film_one', environmentId: 'env', observation: next, ...fields }) };
}

test('server measurement receipts persist and quote exact values without establishing native or creative consumption', t => {
  const f = fixture(t), checked = f.verify();
  assert.equal(checked.verification, 'server-verified-technical-measurement-only');
  assert.equal(checked.establishesNativeConsumption, false); assert.equal(checked.creativeJudgmentVerified, false);
  assert.equal(checked.audioAcceptancePolicy, 'pending-owner-review');
  assert.deepEqual(checked.observer, result().observer); assert.deepEqual(checked.coverage, result().coverage);
  const restarted = createDirectorMcpAudioMeasurementReceipts({ db: f.db });
  assert.deepEqual(restarted.verify({ projectId: 'film_one', environmentId: 'env', observation: f.observation }), checked);
  const reordered = { ...result(), observer: { sha256: 'b'.repeat(64), version: 'fixture-7', tool: 'ffmpeg' } };
  const second = f.owner.issue({ projectId: 'film_one', environmentId: 'env', source, sourceRevision: revision, range, result: reordered, actor: null });
  assert.equal(second.measurementReceipt.resultDigest, f.issued.measurementReceipt.resultDigest, 'JSON object key order does not change the exact canonical result digest.');
});

test('unknown, cross-work, cross-environment and changed result identities cannot be cited as server measurements', t => {
  const f = fixture(t), variants = [
    { receiptId: randomUUID() }, { resultDigest: 'c'.repeat(64) }, { source: { kind: 'asset', assetId: 'video_one' } },
    { source: { kind: 'video-audio', assetId: 'another_asset' } }, { sourceRevision: 'd'.repeat(64) }, { range: { start: 0, end: 2 } },
  ];
  for (const change of variants) assert.throws(() => f.verify({ ...f.observation, measurementReference: { ...f.observation.measurementReference, ...change } }),
    error => error.code === 'director_film_audio_measurement_invalid');
  assert.throws(() => f.verify(f.observation, { projectId: 'film_other' }), /not issued/);
  assert.throws(() => f.verify(f.observation, { environmentId: 'another_env' }), /does not match/);
  for (const change of [{ sourceRevision: 'd'.repeat(64) }, { range: { start: 0, end: 2 } }, { kind: 'direct-native-consumption' }])
    assert.throws(() => f.verify({ ...f.observation, ...change }), error => error.code === 'director_film_audio_measurement_invalid');
});

test('quoted paths, values, units and observer metadata must match actual retained server results', t => {
  const f = fixture(t);
  for (const quotedValues of [[{ path: 'loudness.integratedLufs', value: -10 }], [{ path: 'coverage.complete', value: 'true' }],
    [{ path: 'silence.intervals.8.start', value: 0 }], [{ path: '__proto__.nativeConsumption', value: true }], [],
    [{ path: 'coverage.complete', value: true }, { path: 'coverage.complete', value: true }]])
    assert.throws(() => f.verify({ ...f.observation, measurementReference: { ...f.observation.measurementReference, quotedValues } }),
      error => error.code === 'director_film_audio_measurement_invalid');
  for (const change of [{ observer: { tool: 'model', version: 'fiction' } }, { coverage: 'unknown' },
    { timing: { unit: 'frames', accuracy: 'measured' } }, { timing: { unit: 'samples', accuracy: 'model-estimated' } },
    { timing: { unit: 'samples', accuracy: 'measured', sampleRate: 48000 } },
    { timing: { unit: 'seconds', accuracy: 'measured', errorSeconds: 0 } }])
    assert.throws(() => f.verify({ ...f.observation, ...change }), /contradicts/);
  assert.equal(directorMcpAudioMeasurementReferenceSchema.safeParse(f.observation.measurementReference).success, true);
  assert.equal(directorMcpAudioMeasurementReferenceSchema.safeParse({ receiptId: f.issued.measurementReceipt.receiptId }).success, false);
});

test('modified retained measurements fail integrity checks and invalid private results never receive a receipt', t => {
  const f = fixture(t), row = f.db.prepare('SELECT payload FROM director_external_audio_measurements WHERE id=?').get(f.issued.measurementReceipt.receiptId);
  const damaged = JSON.parse(row.payload); damaged.result.loudness.integratedLufs = -12;
  f.db.prepare('UPDATE director_external_audio_measurements SET payload=? WHERE id=?').run(JSON.stringify(damaged), damaged.id);
  assert.throws(() => f.verify(), /does not match/);
  for (const invalid of [{ ...result(), source: { kind: 'asset', assetId: source.assetId } }, { ...result(), sourceRevision: 'c'.repeat(64) },
    { ...result(), range: { start: 0, end: 4 } }, { ...result(), observer: { tool: 'ffmpeg', version: 'fixture' } },
    { ...result(), audioAcceptancePolicy: 'pass' }, { ...result(), completed: true }])
    assert.throws(() => f.owner.issue({ projectId: 'film_one', environmentId: 'env', source, sourceRevision: revision, range, result: invalid, actor: null }), /no receipt/);
  assert.equal(f.db.prepare('SELECT count(*) AS count FROM director_external_audio_measurements').get().count, 1);
});

test('malformed retained JSON and oversized complete responses fail without issuing another receipt', t => {
  const f = fixture(t), update = f.db.prepare('UPDATE director_external_audio_measurements SET payload=? WHERE id=?');
  for (const damaged of [null, [], 42, { id: f.issued.measurementReceipt.receiptId, result: null }]) {
    update.run(JSON.stringify(damaged), f.issued.measurementReceipt.receiptId);
    assert.throws(() => f.verify(), error => error.code === 'director_film_audio_measurement_invalid');
  }
  for (const invalid of [null, [], undefined]) assert.throws(() => f.owner.issue({ projectId: 'film_one', environmentId: 'env', source,
    sourceRevision: revision, range, result: invalid, actor: null }), /no receipt/);
  const oversized = { ...result(), padding: '' };
  oversized.padding = 'x'.repeat(449900 - Buffer.byteLength(JSON.stringify(oversized)));
  assert.equal(Buffer.byteLength(JSON.stringify(oversized)), 449900);
  assert.throws(() => f.owner.issue({ projectId: 'film_one', environmentId: 'env', source, sourceRevision: revision, range, result: oversized, actor: null }), /complete technical measurement response/);
  assert.equal(f.db.prepare('SELECT count(*) AS count FROM director_external_audio_measurements').get().count, 1);
});
