import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, relative, isAbsolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createDirectorMcpFilm } from '../backend/director-mcp-film.mjs';
import { directorMcpExecutionDigest as digest } from '../backend/director-mcp-fingerprint.mjs';
import { directorFilmEdit } from '../backend/director-mcp-film-policy.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';
import { managedChatGptActor } from '../mcp/actor.mjs';
import { createDirectorService } from '../backend/director.mjs';
import { createDirectorMcpEvidence } from '../backend/director-mcp-evidence.mjs';
import { directorRequestTrace } from '../backend/director-mcp-requirements.mjs';
import { createDirectorMcpGuidance } from '../backend/director-mcp-guidance.mjs';

const actor = managedChatGptActor();
const clone = value => structuredClone(value);
const failure = (statusCode, message = 'Fixture owner rejection') => Object.assign(Error(message), { statusCode });
function signalResult(selection) {
  const sampleRate = 48000, sampleStart = Math.round(selection.range.start * sampleRate), sampleEnd = Math.round(selection.range.end * sampleRate);
  return { schemaVersion: 1, kind: 'signal-measurement', methodVersion: 'director-audio-signal-v1', ...clone(selection),
    observer: { tool: 'ffmpeg', version: 'fixture-7', sha256: 'b'.repeat(64) },
    coverage: { sampleRate, sampleStart, sampleEnd, expectedSamples: sampleEnd - sampleStart, decodedSamples: sampleEnd - sampleStart,
      decodedDuration: (sampleEnd - sampleStart) / sampleRate, complete: true, clock: 'decoded-audio-first-sample', interval: 'half-open' },
    loudness: { integratedLufs: -23.7 }, completed: false, audioAcceptancePolicy: 'pending-owner-review' };
}
async function fixture(t, options = {}) {
  const parent = await ensureDevelopmentDirectory(undefined, 'runs', 'director-film-audio-followup-2026-10-22', 'owner-tests'), directory = await mkdtemp(join(parent, 'data-'));
  const db = new DatabaseSync(join(directory, 'director.sqlite3'));
  db.exec(`CREATE TABLE director_projects(id TEXT PRIMARY KEY,payload TEXT NOT NULL);
    CREATE TABLE director_authoring_requests(request_id TEXT PRIMARY KEY,project_id TEXT NOT NULL,kind TEXT NOT NULL,intent_digest TEXT NOT NULL,applied_revision INTEGER NOT NULL,created_at TEXT NOT NULL,input_json TEXT NOT NULL,operation_id TEXT);
    CREATE TABLE director_external_operations(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,candidate_id TEXT NOT NULL,payload TEXT);`);
  const id = 'director_' + randomUUID(), shots = ['one', 'two'].map(shotId => ({ id: shotId, action: 'A light crosses the empty room.', characterIds: [], dialogue: [], sound: { ambience: '', effects: '', music: '' } }));
  const initial = { id, revision: 1, name: 'Fixture film', environmentId: 'env_one', story: { title: 'Light', endingPrompt: 'The empty room is bright.' }, plan: { shots }, deletedAt: null,
    references: [], authoring: { mode: 'external-mcp', genre: 'film', originalRequest: '사용자 원문 그대로', referenceReceipts: [], requirements: [{ id: 'ending', kind: 'required', text: '방이 밝아짐', evidence: { modalities: ['temporal'] } }] } };
  const sourceRequestId = randomUUID();
  initial.authoring.requestSources = [{ requestId: sourceRequestId, kind: 'create', text: initial.authoring.originalRequest }];
  initial.authoring.requestInterpretation = { mappings: [{ sourceRequestId, start: 0, end: initial.authoring.originalRequest.length, kind: 'required', requirementIds: ['ending'] }] };
  initial.authoring.planRequestTrace = { fingerprint: directorRequestTrace(initial).fingerprint };
  const guidance = await createDirectorMcpGuidance().read({ topic: 'film-review' });
  initial.authoring.appliedGuidance = { ...guidance.appliedGuidance, topics: guidance.topics.filter(item => ['film-review', 'repair-choice'].includes(item.topic)).map(({ topic, contentDigest }) => ({ topic, contentDigest })) };
  db.prepare('INSERT INTO director_projects VALUES(?,?)').run(id, JSON.stringify(initial));
  const stored = projectId => { const row = db.prepare('SELECT payload FROM director_projects WHERE id=?').get(projectId); if (!row) throw failure(404); return JSON.parse(row.payload); };
  const persist = (value, { beforeWrite, afterWrite } = {}) => { db.exec('BEGIN IMMEDIATE'); try { beforeWrite?.(); value.revision = stored(value.id).revision + 1;
    db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), value.id); afterWrite?.(); db.exec('COMMIT'); return clone(value); } catch (error) { db.exec('ROLLBACK'); throw error; } };
  const candidates = new Map(shots.map(shot => { const opId = randomUUID(); return [opId, { id: opId, projectId: id, shotId: shot.id, candidateId: 'candidate_' + shot.id, status: 'succeeded',
    snapshot: { environmentId: 'env_one', visibleRange: { start: 0, end: 4 } }, result: { promptId: 'prompt_' + shot.id, fileIndex: 0 } }]; }));
  const caps = { pixels: 'verified', temporal: 'verified', audio: 'unverified', audiovisual: 'unverified', methodVersion: 'fixture-v1' }, calls = [], renders = new Map(), changed = new Map();
  const measure = source => ({ revision: changed.get(digest(source)) || digest(source), width: 64, height: 64, fps: 4, duration: source.kind === 'asset' && source.assetId.startsWith('render_') ? 8 : 4, hasAudio: options.hasAudio === true });
  const receipt = op => ({ workId: id, operationId: op.id, environmentId: 'env_one', exportId: op.id, renderPlanFingerprint: op.snapshot.renderPlanFingerprint, assemblyKey: op.compiled.assemblyKey });
  const media = {
    async probeSource(env, { source, sourceRevision }) { calls.push('probe'); const info = measure(source); if (sourceRevision && sourceRevision !== info.revision) throw failure(409); return { ...info, source, sourceRevision: info.revision }; },
    async compileRender(snapshot) { calls.push('compile'); let at = 0; const timeMap = snapshot.clips.map(clip => { const start = at; at += clip.sourceOut - clip.sourceIn; return { ...clip, timelineStart: start, timelineEnd: at, frameStart: start * 4, frameCount: (at - start) * 4 }; });
      return { snapshotFingerprint: digest(snapshot), assemblyKey: digest(snapshot.clips), timeMap, outputOptions: { format: 'mp4', fps: 4, width: 64, height: 64 }, compiledFingerprint: digest(timeMap) }; },
    async startRender(op, { onPrepared }) { calls.push('start'); await onPrepared(); if (options.unknown) throw failure(504); const result = { status: 'succeeded', receipt: receipt(op), result: { ...receipt(op), completed: false } }; renders.set(op.id, result); return clone(result); },
    async inspectRender(op) { calls.push('inspect'); return clone(renders.get(op.id) || { status: 'unknown' }); },
    async cancelRender(op) { calls.push('cancel'); return options.cancelUnknown ? { status: 'unknown' } : { status: 'canceled', receipt: receipt(op) }; },
    async saveRender(op) { calls.push('save'); if (options.saveFailure) return { status: 'failed', receipt: receipt(op), result: { completed: false } };
      const source = { kind: 'asset', assetId: 'render_' + op.id }, measurement = measure(source);
      return { status: 'succeeded', receipt: receipt(op), result: { assetId: source.assetId, source, sourceRevision: measurement.revision, measurement, saveStatus: 'saved', completed: false } }; },
    async readRendered(op) { const source = { kind: 'asset', assetId: op.result.assetId }, measurement = measure(source); if (op.result.sourceRevision && measurement.revision !== op.result.sourceRevision) throw failure(409);
      return { source, sourceRevision: measurement.revision, measurement, assetId: source.assetId }; },
    derivedReferenceIdempotent: true,
    async deriveFrameSource(env, value) { calls.push('derive'); return { id: 'cached_' + digest(value).slice(0, 24), sourceId: 'cached_' + digest(value).slice(0, 24), environmentId: env,
      revision: digest({ cached: value }), width: 64, height: 64, frameIndex: value.edge === 'start' ? 0 : 15, time: value.edge === 'start' ? value.sourceIn : value.sourceOut - .25, originalRevision: value.sourceRevision }; },
    ...options.media,
  };
  const evidence = {
    capabilities(who) { return who?.provider === 'chatgpt' ? clone(caps) : { pixels: 'unverified', temporal: 'unverified', audio: 'unverified', audiovisual: 'unverified' }; },
    async prepare(input) { const measurement = measure(input.source); if (input.sourceRevision !== measurement.revision) throw failure(409); if (input.kind === 'audio' && !measurement.hasAudio) throw failure(409);
      return { ...clone(input), measurement, fullFrameCoverage: input.kind === 'temporal', methodVersion: 'fixture-evidence-v1', parts: [0, 1].map(index => ({ index, recipeDigest: digest({ ...input, index }), modality: input.kind === 'audio' ? 'audio' : 'pixels', times: [input.range.start, input.range.end] })) }; },
    async read(manifest, index) { return { sourceRevision: manifest.sourceRevision, part: { ...manifest.parts[index], mediaDigest: digest({ manifest, index }) }, content: [{ type: manifest.kind === 'audio' ? 'audio' : 'image', mimeType: manifest.kind === 'audio' ? 'audio/wav' : 'image/png', data: Buffer.from('mock-media-only').toString('base64') }] }; },
    ...options.evidence,
  };
  const execution = { operationGet(opId) { if (!candidates.has(opId)) throw failure(404); return { operation: clone(candidates.get(opId)) }; } };
  const serviceOptions = { db, persist, stored, assertOpen() {}, execution, media, evidence, readSourceImage: options.readSourceImage, pollMs: 50 };
  let owner = createDirectorMcpFilm(serviceOptions);
  t.after(async () => { await owner.close(); db.close(); const child = relative(parent, directory); assert.ok(child && !child.startsWith('..') && !isAbsolute(child)); await rm(directory, { recursive: true, force: true }); });
  const input = extra => ({ requestId: randomUUID(), expectedRevision: stored(id).revision, ...extra });
  return { id, db, directory, initial, caps, calls, media, evidence, execution, changed, candidates, get owner() { return owner; }, get project() { return stored(id); }, input,
    async restart() { await owner.close(); owner = createDirectorMcpFilm(serviceOptions); },
    async edit(extra = {}) { return owner.editSave(id, input({ reason: '두 컷을 사용한다.', placements: [...candidates.values()].map((op, index) => ({ id: 'p' + index, shotId: op.shotId, operationId: op.id,
      sourceRevision: measure({ kind: 'job', environmentId: 'env_one', promptId: op.result.promptId, fileIndex: 0 }).revision, sourceIn: 0, sourceOut: 4 })), ...extra }), actor); },
    async rendered(extra = {}) { const accepted = await owner.render(id, input({ options: { format: 'mp4' }, ...extra }), actor); const opId = accepted.operation.id;
      for (let attempt = 0; attempt < 50; attempt++) { const op = owner.operationGet(id, opId).operation; if (!['queued', 'running'].includes(op.status)) return op; await delay(10); } throw Error('Mock render did not finish.'); },
    async evidenceFor(target, kind = 'temporal', readParts = true) { const accepted = await owner.evidencePrepare(id, input({ target, kind }), actor), evidenceId = accepted.evidence.id;
      if (readParts) for (let index = 0; index < accepted.evidence.partCount; index++) await owner.evidencePart(id, evidenceId, index, actor); return accepted; },
    async judge(target, result = 'pass', settings = {}) { const proof = await this.evidenceFor(target, settings.kind || 'temporal', settings.readParts !== false), profile = proof.evidence.profile;
      return owner.reviewSave(id, input({ target, basisFingerprint: proof.evidence.basisFingerprint, profileVersion: profile.id, evidenceIds: [proof.evidence.id],
        consumption: { method: settings.method || 'ordered-frames', parts: [{ evidenceId: proof.evidence.id, partIndices: [0, 1] }] },
        ...(settings.repairs ? { repairs: settings.repairs } : {}),
        ...(settings.audioObservations ? { audioObservations: settings.audioObservations } : {}),
        ...(['fail', 'uncertain'].includes(result) ? { repairDecisions: profile.items.map(item => ({ defectId: item.id, options: [{ action: 'request-evidence', assessment: 'Obtain better exact evidence before a repair.' }, { action: 'stop', assessment: 'Retain the defect if sufficient evidence cannot be obtained.' }], chosenAction: 'request-evidence', reason: 'Inspect additional evidence before spending any generation.' })) } : {}),
        items: profile.items.map(item => ({ id: item.id, result, observed: '실제 fixture 자료에 대한 선언이며 지각 실기가 아니다.' })) }), actor); },
  };
}

test('explicit placements render and save but complete only after every used range, real boundary and exact full output is reviewed', async t => {
  const f = await fixture(t); await f.edit(); const op = await f.rendered(); assert.equal(op.status, 'succeeded'); assert.equal(op.result.completed, false); assert.equal(f.owner.state(f.id).completed, false);
  await assert.rejects(f.owner.deliver(f.id, f.input({ renderOperationId: op.id }), actor), error => error.code === 'director_film_delivery_review_required');
  for (const placement of directorFilmEdit(f.project).placements) await f.judge({ kind: 'placement', placementId: placement.id });
  await f.judge({ kind: 'boundary', renderOperationId: op.id, leftPlacementId: 'p0', rightPlacementId: 'p1' });
  await f.judge({ kind: 'render', operationId: op.id });
  const delivery = await f.owner.deliver(f.id, f.input({ renderOperationId: op.id }), actor);
  assert.deepEqual(delivery.delivery.outputOptions, op.compiled.outputOptions);
  assert.equal(delivery.delivery.completed, true); assert.equal(f.owner.state(f.id).completed, true); assert.equal(f.calls.filter(item => item === 'start').length, 1);
  assert.equal(f.owner.locate(f.id, delivery.delivery.id, 5).placementId, 'p1'); assert.equal(f.owner.locate(f.id, delivery.delivery.id, 5).sourceTime, 1);
  await f.judge({ kind: 'candidate', operationId: [...f.candidates.keys()][0] }, 'fail');
  assert.equal(f.owner.state(f.id).completed, true, 'A judgment outside the exact used placement/render review scope cannot invalidate this delivery.');
  await f.judge({ kind: 'render', operationId: op.id }, 'fail');
  assert.equal(f.owner.state(f.id).completed, false); assert.equal(f.owner.state(f.id).reviewReconfirmationRequired, true);
  assert.equal(JSON.parse(f.db.prepare('SELECT payload FROM director_external_deliveries WHERE id=?').get(delivery.delivery.id).payload).completed, true, 'The historical delivery remains immutable.');
  const text = '사용자 피드백 원문: 두 번째 장면을 더 밝게'; f.owner.feedback(f.id, f.input({ deliveryId: delivery.delivery.id, text, time: 5 }), actor);
  assert.equal(f.owner.page(f.id, 'feedback').total, 1); assert.equal(f.owner.state(f.id).completed, false);
  await f.restart(); assert.equal(f.owner.locate(f.id, delivery.delivery.id, 5).operationId, [...f.candidates.values()][1].id);
  assert.equal(f.project.authoring.originalRequest, f.initial.authoring.originalRequest);
});

test('Film audio edit retains exact registered byte receipts and declared take provenance across replay, restart and later video edits', async t => {
  const revision = 'a'.repeat(64), probes = [];
  const f = await fixture(t, { media: { async probeAudio(env, selection) { probes.push({ env, selection });
    return { sourceRevision: revision, duration: 8, sampleRate: 48000, channels: 2 }; } } });
  const audioMix = { schemaVersion: 1, cues: [{ cueId: 'music', role: 'music', source: { kind: 'asset', assetId: 'music_asset' },
    sourceRevision: revision, sourceIn: 0, sourceOut: 4, timelineStart: 1, provenance: { kind: 'music-repaint', workId: 'music_work', parentAssetId: 'original_music' } }],
  original: { muted: true, gainDb: 0 } };
  const first = await f.edit({ audioMix }), saved = structuredClone(f.project.authoring.film.audioMix);
  assert.deepEqual(saved.cues[0].provenance, audioMix.cues[0].provenance);
  assert.equal(f.project.authoring.film.audioSourceReceipts[0].verification, 'registered-source-bytes-and-audio-stream-only');
  assert.equal(f.project.authoring.film.audioSourceReceipts[0].attribution, 'client-declared-not-proven-by-source-inspection');
  assert.equal(f.project.authoring.film.audioAcceptancePolicy, 'pending-owner-review');
  const journal = f.db.prepare("SELECT input_json FROM director_authoring_requests WHERE request_id=?").get(first.receipt.requestId);
  const replay = await f.owner.editSave(f.id, JSON.parse(journal.input_json), actor);
  assert.equal(replay.reused, true);
  await f.restart(); assert.deepEqual(f.project.authoring.film.audioMix, saved);
  await f.edit(); assert.deepEqual(f.project.authoring.film.audioMix, saved);
  assert.equal(probes.every(item => item.env === 'env_one' && item.selection.sourceRevision === revision), true);
  const op = await f.rendered(); assert.deepEqual(op.snapshot.audioMix, saved);
  assert.equal(f.owner.state(f.id).completed, false);
});

test('Film rejects changed registered audio before a new edit or render is admitted', async t => {
  let revision = 'a'.repeat(64);
  const f = await fixture(t, { media: { async probeAudio() { return { sourceRevision: revision, duration: 8, sampleRate: 48000 }; } } });
  const audioMix = { schemaVersion: 1, cues: [{ cueId: 'music', role: 'music', source: { kind: 'asset', assetId: 'music_asset' },
    sourceRevision: revision, sourceIn: 0, sourceOut: 4, timelineStart: 0, provenance: { kind: 'registered-audio' } }] };
  await f.edit({ audioMix }); const before = f.project.revision;
  revision = 'b'.repeat(64);
  await assert.rejects(f.edit(), error => error.code === 'director_film_audio_invalid');
  await assert.rejects(f.rendered(), error => error.code === 'director_film_audio_invalid');
  assert.equal(f.project.revision, before); assert.equal(f.calls.includes('compile'), false);
  assert.equal(f.owner.page(f.id, 'operations').items.length, 0);
});

test('edit_save rejects a cue sample-grid overrun before saving even when nominal seconds fit', async t => {
  const revision = 'a'.repeat(64), f = await fixture(t, { media: {
    async probeAudio() { return { sourceRevision: revision, duration: 1, sampleRate: 44100, channels: 1 }; },
  } });
  const operation = [...f.candidates.values()][0], placements = [{ id: 'p0', shotId: operation.shotId, operationId: operation.id,
    sourceRevision: digest({ kind: 'job', environmentId: 'env_one', promptId: operation.result.promptId, fileIndex: 0 }), sourceIn: 0, sourceOut: .10001 }];
  const audioMix = { schemaVersion: 1, cues: [{ cueId: 'short-cue', role: 'sfx', source: { kind: 'asset', assetId: 'audio_asset' }, sourceRevision: revision,
    sourceIn: .00001, sourceOut: .10002, timelineStart: 0, provenance: { kind: 'registered-audio' } }] };
  const before = clone(f.project);
  await assert.rejects(f.edit({ placements, audioMix }), error => error.code === 'director_film_audio_invalid' && /output sample grid/.test(error.message));
  assert.deepEqual(f.project, before); assert.equal(f.owner.page(f.id, 'impacts').total, 0); assert.equal(f.owner.page(f.id, 'operations').total, 0);
  assert.equal(f.calls.includes('compile'), false);
  audioMix.cues[0].sourceOut = .1;
  const accepted = await f.edit({ placements, audioMix }); assert.equal(accepted.project.revision, before.revision + 1);
  assert.equal(f.project.authoring.film.audioMix.cues[0].sourceOut, .1, 'Only an explicit caller trim changes the cue; the server does not cut its ending.');
});

test('prepared audio observations are retained as declarations without promoting host consumption or passing acting', async t => {
  const f = await fixture(t); await f.edit();
  const [operation] = f.candidates.values();
  const sourceRevision = digest({ kind: 'job', environmentId: 'env_one', promptId: operation.result.promptId, fileIndex: 0 });
  const observation = { kind: 'asr', sourceRevision, range: { start: 0, end: 4 }, cueIds: [], observer: { tool: 'qwen-asr', version: 'installed-worker' },
    coverage: 'unknown', timing: { unit: 'none', accuracy: 'unavailable' }, findings: 'Transcript only; not acting or AV evidence.', uncertainty: ['No segment or word timing returned.'] };
  const result = await f.judge({ kind: 'placement', placementId: 'p0' }, 'uncertain', { audioObservations: [observation] });
  const record = (await f.owner.handle({ method: 'GET', path: `/api/director/mcp/projects/${f.id}/judgments/${result.judgment.id}`, actor })).data;
  assert.equal(record.audioObservations.verification, 'client-declared-observation-not-verified-consumption');
  assert.equal(record.audioObservations.acceptancePolicy, 'pending-owner-review');
  assert.equal(record.clientCapabilities.audio, 'unverified'); assert.equal(record.perceptionVerifiedByServer, false);
  await assert.rejects(f.judge({ kind: 'placement', placementId: 'p0' }, 'uncertain', { audioObservations: [{ ...observation, sourceRevision: 'f'.repeat(64) }] }),
    error => error.code === 'director_film_audio_observation_stale');
});

test('audio signal measurement route issues only technical receipts without changing work revision and rejects arbitrary paths and unbounded ranges', async t => {
  const calls = [], f = await fixture(t, { media: { async measureAudio(env, selection) { calls.push({ env, selection }); return signalResult(selection); } } });
  const revision = 'a'.repeat(64), path = `/api/director/mcp/projects/${f.id}/audio/measure`;
  const result = await f.owner.handle({ method: 'GET', path, query: { assetId: 'audio_asset', sourceRevision: revision, start: '0', end: '3' }, actor });
  assert.equal(result.data.completed, false); assert.equal(calls[0].env, 'env_one'); assert.deepEqual(calls[0].selection.range, { start: 0, end: 3 });
  assert.equal(result.data.measurementReceipt.verification, 'server-issued-technical-measurement-only');
  assert.equal(f.project.revision, 1); assert.equal(f.owner.page(f.id, 'reviews').items.length, 0);
  for (const query of [{ assetId: 'audio_asset', sourceRevision: revision, start: '0', end: '121' },
    { assetId: '../audio.wav', sourceRevision: revision, start: '0', end: '3' },
    { assetId: 'audio_asset', sourceRevision: revision, start: '0', end: '3', environmentId: 'another' }])
    await assert.rejects(f.owner.handle({ method: 'GET', path, query, actor }), error => error.statusCode === 400);
  assert.equal(calls.length, 1);
});

test('reviews bind exact issued technical quotes across restart without rewriting legacy declarations or native-consumption gates', async t => {
  let audioRevision = 'a'.repeat(64);
  const f = await fixture(t, { hasAudio: true, media: {
    async probeAudio() { return { sourceRevision: audioRevision, duration: 8, sampleRate: 48000 }; },
    async measureAudio(env, selection) { return signalResult(selection); },
  } });
  await f.edit(); const op = await f.rendered(), target = { kind: 'render', operationId: op.id };
  const legacyObservation = { kind: 'signal-measurement', sourceRevision: op.result.sourceRevision, range: { start: 0, end: 3 }, cueIds: [],
    observer: { tool: 'ffmpeg', version: 'client-only' }, coverage: 'unknown', timing: { unit: 'none', accuracy: 'unknown' }, findings: 'Unverified client-declared level observation.' };
  const legacy = await f.judge(target, 'uncertain', { audioObservations: [legacyObservation] });
  const legacyPayload = f.db.prepare('SELECT payload FROM director_external_reviews WHERE id=?').get(legacy.judgment.id).payload;
  const measured = (await f.owner.handle({ method: 'GET', path: `/api/director/mcp/projects/${f.id}/audio/measure`,
    query: { assetId: op.result.assetId, sourceKind: 'video-audio', sourceRevision: audioRevision, start: '0', end: '3' }, actor })).data;
  const { receiptId, resultDigest, source, sourceRevision, range } = measured.measurementReceipt;
  const observation = { kind: 'signal-measurement', sourceRevision, range, cueIds: [], observer: { tool: 'ffmpeg', version: 'fixture-7' }, coverage: 'complete',
    timing: { unit: 'samples', accuracy: 'measured', sampleRate: 48000 }, findings: 'Exact technical level only; no listening or acting conclusion.',
    measurementReference: { receiptId, resultDigest, source, sourceRevision, range, quotedValues: [{ path: 'loudness.integratedLufs', value: -23.7 }] } };
  await f.restart();
  const accepted = await f.judge(target, 'uncertain', { audioObservations: [observation] });
  const record = JSON.parse(f.db.prepare('SELECT payload FROM director_external_reviews WHERE id=?').get(accepted.judgment.id).payload);
  assert.equal(record.audioObservations.items[0].serverMeasurement.verification, 'server-verified-technical-measurement-only');
  assert.notEqual(sourceRevision, op.result.sourceRevision, 'The audio owner revision stays separate from video owner revision.');
  assert.equal(record.audioObservations.items[0].serverMeasurement.association.targetSourceRevision, op.result.sourceRevision);
  assert.equal(record.audioObservations.items[0].serverMeasurement.establishesNativeConsumption, false);
  assert.equal(record.perceptionVerifiedByServer, false); assert.equal(record.clientCapabilities.audio, 'unverified');
  assert.equal(f.owner.state(f.id).completed, false);
  assert.equal(f.db.prepare('SELECT payload FROM director_external_reviews WHERE id=?').get(legacy.judgment.id).payload, legacyPayload);
  await assert.rejects(f.judge(target, 'pass', { audioObservations: [observation] }), error => error.code === 'director_film_review_evidence_missing');
  audioRevision = 'c'.repeat(64);
  await assert.rejects(f.judge(target, 'uncertain', { audioObservations: [observation] }), error => error.code === 'director_film_audio_observation_stale');
});

test('a matching rendered video receipt cannot verify an unrelated retained music cue identity', async t => {
  const revision = 'a'.repeat(64), f = await fixture(t, { hasAudio: true, media: {
    async probeAudio() { return { sourceRevision: revision, duration: 8, sampleRate: 48000 }; },
    async measureAudio(env, selection) { return signalResult(selection); },
  } });
  await f.edit({ audioMix: { schemaVersion: 1, cues: [{ cueId: 'unrelated-music', role: 'music', source: { kind: 'asset', assetId: 'music_b' }, sourceRevision: revision,
    sourceIn: 0, sourceOut: 4, timelineStart: 0, provenance: { kind: 'registered-audio' } }] } });
  const op = await f.rendered(), target = { kind: 'render', operationId: op.id };
  const measured = (await f.owner.handle({ method: 'GET', path: `/api/director/mcp/projects/${f.id}/audio/measure`,
    query: { assetId: op.result.assetId, sourceKind: 'video-audio', sourceRevision: revision, start: '0', end: '3' }, actor })).data;
  const { receiptId, resultDigest, source, sourceRevision, range } = measured.measurementReceipt;
  const observation = { kind: 'signal-measurement', sourceRevision, range, cueIds: ['unrelated-music'], observer: { tool: 'ffmpeg', version: 'fixture-7' },
    coverage: 'complete', timing: { unit: 'samples', accuracy: 'measured' }, findings: 'Cannot attribute a video mix measurement to a different source cue.',
    measurementReference: { receiptId, resultDigest, source, sourceRevision, range, quotedValues: [{ path: 'loudness.integratedLufs', value: -23.7 }] } };
  await assert.rejects(f.judge(target, 'uncertain', { audioObservations: [observation] }), error => error.code === 'director_film_audio_measurement_invalid');
});

test('measurement failures, changed works, deleted works and closing owners cannot issue late technical receipts', async t => {
  for (const condition of ['failure', 'revision', 'deleted', 'closing']) {
    let resolve, entered;
    const started = new Promise(done => { entered = done; }), deferred = new Promise(done => { resolve = done; });
    const f = await fixture(t, { media: { async measureAudio(env, selection) { entered(); await deferred;
      if (condition === 'failure') throw failure(409, 'Exact source changed during measurement.'); return signalResult(selection); } } });
    const request = f.owner.handle({ method: 'GET', path: `/api/director/mcp/projects/${f.id}/audio/measure`,
      query: { assetId: 'audio_asset', sourceRevision: 'a'.repeat(64), start: '0', end: '3' }, actor });
    await started;
    let closing;
    if (condition === 'revision' || condition === 'deleted') {
      const value = f.project; if (condition === 'revision') value.revision++; else value.deletedAt = new Date().toISOString();
      f.db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), f.id);
    } else if (condition === 'closing') closing = f.owner.close();
    resolve(); await assert.rejects(request);
    if (closing) await closing;
    assert.equal(f.db.prepare('SELECT count(*) AS count FROM director_external_audio_measurements').get().count, 0, condition);
  }
});

test('even complete issued mock audio plus verified fixture capability cannot pass new audio acceptance before owner criteria', async t => {
  const revision = 'a'.repeat(64), f = await fixture(t, { hasAudio: true, media: { async probeAudio() { return { sourceRevision: revision, duration: 8, sampleRate: 48000 }; } } });
  await f.edit({ audioMix: { schemaVersion: 1, cues: [{ cueId: 'music', role: 'music', source: { kind: 'asset', assetId: 'music_asset' }, sourceRevision: revision,
    sourceIn: 0, sourceOut: 4, timelineStart: 0, provenance: { kind: 'registered-audio' } }] } });
  const op = await f.rendered(), target = { kind: 'render', operationId: op.id };
  const visual = await f.evidenceFor(target, 'temporal'), sound = await f.evidenceFor(target, 'audio');
  f.caps.audio = 'verified'; f.caps.audiovisual = 'verified';
  const proofs = [visual.evidence, sound.evidence];
  await assert.rejects(f.owner.reviewSave(f.id, f.input({ target, basisFingerprint: visual.evidence.basisFingerprint,
    profileVersion: visual.evidence.profile.id, evidenceIds: proofs.map(item => item.id),
    consumption: { method: 'mixed', parts: proofs.map(item => ({ evidenceId: item.id, partIndices: [0, 1] })) },
    items: visual.evidence.profile.items.map(item => ({ id: item.id, result: 'pass', observed: 'Mock observation only; final criteria remain pending.' })) }), actor),
  error => error.code === 'director_film_review_evidence_missing' && error.missingItems.includes('audio-acceptance-policy'));
  assert.equal(f.owner.state(f.id).completed, false); assert.equal(f.owner.page(f.id, 'reviews').items.length, 0);
});

test('audio repair plans are required for a failed boundary only when changed cue sound overlaps that boundary', async t => {
  const revision = 'a'.repeat(64), f = await fixture(t, { hasAudio: true, media: { async probeAudio() { return { sourceRevision: revision, duration: 8, sampleRate: 48000 }; } } });
  const candidates = [...f.candidates.values()];
  const placements = [candidates[0], candidates[1], candidates[1]].map((operation, index) => ({ id: 'p' + index, shotId: operation.shotId, operationId: operation.id,
    sourceRevision: digest({ kind: 'job', environmentId: 'env_one', promptId: operation.result.promptId, fileIndex: 0 }), sourceIn: 0, sourceOut: 4 }));
  const cue = (cueId, timelineStart) => ({ cueId, role: 'music', source: { kind: 'asset', assetId: 'music_asset' }, sourceRevision: revision,
    sourceIn: 0, sourceOut: 1, timelineStart, gainDb: 0, provenance: { kind: 'registered-audio' } });
  await f.edit({ placements, audioMix: { schemaVersion: 1, cues: [cue('early', 1), cue('late', 9)] } });
  const op = await f.rendered(), target = { kind: 'boundary', renderOperationId: op.id, leftPlacementId: 'p0', rightPlacementId: 'p1' };
  const failed = await f.judge(target, 'fail');
  const unrelated = structuredClone(f.project.authoring.film.audioMix); unrelated.cues[1].gainDb = -6;
  await f.edit({ placements, audioMix: unrelated });
  const corrective = structuredClone(unrelated); corrective.cues[0].gainDb = -6;
  await assert.rejects(f.edit({ placements, audioMix: corrective }), error => error.code === 'director_film_repair_plan_required'
    && error.requiredRepairs.some(item => item.judgmentId === failed.judgment.id));
  const repairs = await repairFor(f, failed.judgment.id, 'permitted-plan-change');
  await f.edit({ placements, audioMix: corrective, repairs });
  assert.equal(f.owner.state(f.id).unresolvedObservationCount, 1);
});

test('changing original sound after a whole audio failure needs a compared plan but an identical control save stays available', async t => {
  const f = await fixture(t, { hasAudio: true, media: { async probeAudio() { throw Error('No external cue should be probed.'); } } });
  await f.edit({ audioMix: { schemaVersion: 1, cues: [], original: { muted: false, gainDb: 0 } } });
  const op = await f.rendered(), failed = await f.judge({ kind: 'render', operationId: op.id }, 'uncertain');
  await f.edit();
  await assert.rejects(f.edit({ audioMix: { schemaVersion: 1, cues: [], original: { muted: true, gainDb: 0 } } }),
    error => error.code === 'director_film_repair_plan_required' && error.requiredRepairs.some(item => item.judgmentId === failed.judgment.id));
  assert.equal(f.project.authoring.film.audioMix.original.muted, false);
});

test('bell counterexample cannot pass silent frame evidence through legacy unclassified or explicitly audio required conditions', async t => {
  for (const classification of [undefined, { modalities: ['audio'] }]) {
    const f = await fixture(t);
    const value = f.project;
    value.authoring.requirements = [{ id: 'ending', kind: 'required', text: 'A bell must be audible.', ...(classification ? { evidence: classification } : {}) }];
    value.plan.shots.forEach(shot => { shot.sound = {}; shot.dialogue = []; });
    value.authoring.planRequestTrace = { fingerprint: directorRequestTrace(value).fingerprint };
    f.db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), f.id);
    await f.edit(); const op = await f.rendered();
    for (const placement of directorFilmEdit(f.project).placements) await f.judge({ kind: 'placement', placementId: placement.id });
    await f.judge({ kind: 'boundary', renderOperationId: op.id, leftPlacementId: 'p0', rightPlacementId: 'p1' });
    await assert.rejects(f.judge({ kind: 'render', operationId: op.id }), error => error.code === 'director_film_review_evidence_missing' && error.missingItems.includes('requirement:ending'));
    await assert.rejects(f.owner.deliver(f.id, f.input({ renderOperationId: op.id }), actor), error => error.code === 'director_film_delivery_review_required');
    assert.equal(f.owner.state(f.id).completed, false);
  }
});

test('audio classification still requires verified client audio consumption even when an audio stream exists', async t => {
  const f = await fixture(t, { hasAudio: true }), value = f.project;
  value.authoring.requirements[0].evidence = { modalities: ['audio'] };
  value.authoring.planRequestTrace = { fingerprint: directorRequestTrace(value).fingerprint };
  f.db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), f.id);
  await f.edit(); const op = await f.rendered();
  const target = { kind: 'render', operationId: op.id }, temporal = await f.evidenceFor(target), audio = await f.evidenceFor(target, 'audio');
  await assert.rejects(f.owner.reviewSave(f.id, f.input({ target, basisFingerprint: audio.evidence.basisFingerprint, profileVersion: audio.evidence.profile.id,
    evidenceIds: [temporal.evidence.id, audio.evidence.id], consumption: { method: 'mixed', parts: [temporal, audio].map(item => ({ evidenceId: item.evidence.id, partIndices: [0, 1] })) },
    items: audio.evidence.profile.items.map(item => ({ id: item.id, result: 'pass', observed: 'Client assertion is insufficient.' })) }), actor),
  error => error.code === 'director_film_review_evidence_missing' && error.missingItems.includes('requirement:ending'));
});

test('immutable completed delivery remains historical when its exact current output is deleted changed or inaccessible', async t => {
  const f = await fixture(t); await f.edit(); const op = await f.rendered();
  for (const placement of directorFilmEdit(f.project).placements) await f.judge({ kind: 'placement', placementId: placement.id });
  await f.judge({ kind: 'boundary', renderOperationId: op.id, leftPlacementId: 'p0', rightPlacementId: 'p1' });
  await f.judge({ kind: 'render', operationId: op.id });
  const delivered = await f.owner.deliver(f.id, f.input({ renderOperationId: op.id }), actor), deliveryId = delivered.delivery.id;
  const readOriginal = f.media.readRendered, original = f.db.prepare('SELECT payload FROM director_external_deliveries WHERE id=?').get(deliveryId).payload;
  const get = async () => (await f.owner.handle({ method: 'GET', path: '/api/director/mcp/projects/' + f.id + '/film', actor })).data;
  const valid = await get(); assert.equal(valid.completed, true); assert.equal(valid.currentOutput.valid, true); assert.equal(valid.currentOutput.revisionMatches, true);
  for (const [status, expected] of [[404, 'unavailable'], [409, 'changed-or-unavailable'], [403, 'inspection-failed']]) {
    f.media.readRendered = async () => { throw failure(status); };
    const state = await get(); assert.equal(state.recordedCompleted, true); assert.equal(state.completed, false); assert.equal(state.currentOutput.status, expected); assert.equal(state.currentOutput.valid, false);
    assert.equal(f.db.prepare('SELECT payload FROM director_external_deliveries WHERE id=?').get(deliveryId).payload, original);
  }
  f.media.readRendered = async ownerOp => ({ ...await readOriginal(ownerOp), sourceRevision: digest('replaced-output') });
  const changed = await get(); assert.equal(changed.currentOutput.status, 'revision-mismatch'); assert.equal(changed.currentOutput.accessible, true); assert.equal(changed.currentOutput.revisionMatches, false); assert.equal(changed.completed, false);
  f.media.readRendered = readOriginal; assert.equal((await get()).completed, true);
  await f.judge({ kind: 'render', operationId: op.id }, 'fail');
  const failed = await get(); assert.equal(failed.recordedCompleted, true); assert.equal(failed.completed, false);
  assert.equal(f.db.prepare('SELECT payload FROM director_external_deliveries WHERE id=?').get(deliveryId).payload, original);
});

test('historical completion survives current plan and profile invalidation while current completion is false', async t => {
  for (const change of ['plan', 'legacy-profile']) {
    const f = await fixture(t); await f.edit(); const op = await f.rendered();
    for (const placement of directorFilmEdit(f.project).placements) await f.judge({ kind: 'placement', placementId: placement.id });
    await f.judge({ kind: 'boundary', renderOperationId: op.id, leftPlacementId: 'p0', rightPlacementId: 'p1' });
    await f.judge({ kind: 'render', operationId: op.id });
    const delivered = await f.owner.deliver(f.id, f.input({ renderOperationId: op.id }), actor);
    if (change === 'plan') {
      const value = f.project; value.plan.shots[0].action = 'A different required action.'; value.revision++;
      f.db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), f.id);
    } else {
      const legacy = { ...delivered.delivery, profileVersion: 'external-film-review-v1' };
      f.db.prepare('UPDATE director_external_deliveries SET payload=? WHERE id=?').run(JSON.stringify(legacy), legacy.id);
    }
    const before = f.db.prepare('SELECT payload FROM director_external_deliveries WHERE id=?').get(delivered.delivery.id).payload;
    const result = await f.owner.currentState(f.id); assert.equal(result.recordedCompleted, true); assert.equal(result.completed, false);
    assert.equal(f.db.prepare('SELECT payload FROM director_external_deliveries WHERE id=?').get(delivered.delivery.id).payload, before);
  }
});

test('an actual changed edit clears the current delivery while retained completion history stays visible and immutable', async t => {
  const f = await fixture(t); await f.edit(); const op = await f.rendered();
  for (const placement of directorFilmEdit(f.project).placements) await f.judge({ kind: 'placement', placementId: placement.id });
  await f.judge({ kind: 'boundary', renderOperationId: op.id, leftPlacementId: 'p0', rightPlacementId: 'p1' });
  await f.judge({ kind: 'render', operationId: op.id });
  const delivered = await f.owner.deliver(f.id, f.input({ renderOperationId: op.id }), actor);
  const original = f.db.prepare('SELECT payload FROM director_external_deliveries WHERE id=?').get(delivered.delivery.id).payload;
  await f.owner.editSave(f.id, f.input({ reason: 'Shorten the first used range while preserving the delivered version.',
    placements: directorFilmEdit(f.project).placements.map((item, index) => ({ id: item.id, shotId: item.shotId, operationId: item.operationId,
      sourceRevision: item.sourceRevision, sourceIn: item.sourceIn, sourceOut: index === 0 ? item.sourceOut - .25 : item.sourceOut })) }), actor);
  assert.equal(directorFilmEdit(f.project).currentDeliveryId, null);
  const state = await f.owner.currentState(f.id);
  assert.equal(state.recordedCompleted, true); assert.equal(state.recordedCompletionScope, 'any-retained-delivery');
  assert.equal(state.hasCompletedDeliveryHistory, true); assert.equal(state.retainedCompletedDeliveryCount, 1);
  assert.equal(state.completed, false); assert.equal(state.currentOutput.status, 'no-current-delivery'); assert.ok(state.currentOutput.checkedAt);
  assert.equal(f.db.prepare('SELECT payload FROM director_external_deliveries WHERE id=?').get(delivered.delivery.id).payload, original);
});

test('execution requirement pass uses exact owner accounting and current candidate bytes while an unavailable budget meter blocks AI assertions', async t => {
  const f = await fixture(t), candidate = [...f.candidates.values()][0];
  const source = { kind: 'job', environmentId: 'env_one', promptId: candidate.result.promptId, fileIndex: 0 };
  candidate.result.measurement = { revision: digest(source) };
  candidate.accounting = 'spent'; candidate.dispatchPrepared = true;
  f.db.prepare('INSERT INTO director_external_operations VALUES(?,?,?,?)').run(candidate.id, f.id, candidate.candidateId, JSON.stringify(candidate));
  let spent = 1;
  f.execution.summary = () => ({ policy: { spent, reserved: 0 } });
  const value = f.project;
  value.authoring.requirements[0].evidence = { modalities: ['execution-history'], executionChecks: [
    { kind: 'max-native-submissions', maximum: 1 }, { kind: 'preserve-candidate', operationId: candidate.id, sourceRevision: digest(source) },
  ] };
  value.authoring.planRequestTrace = { fingerprint: directorRequestTrace(value).fingerprint };
  f.db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), f.id);
  await f.edit(); const op = await f.rendered(), target = { kind: 'render', operationId: op.id };
  const accepted = await f.judge(target);
  const review = JSON.parse(f.db.prepare('SELECT payload FROM director_external_reviews WHERE id=?').get(accepted.judgment.id).payload);
  assert.equal(review.executionHistory.requirements[0].result, 'pass');
  assert.equal(review.executionHistory.requirements[0].checks[0].actualSpent, 1);
  assert.deepEqual(review.executionHistory.requirements[0].checks[0].operationIds, [candidate.id]);
  assert.equal(review.executionHistory.requirements[0].checks[1].actualSourceRevision, digest(source));
  spent = 0;
  await assert.rejects(f.judge(target), error => error.code === 'director_film_review_evidence_missing' && error.missingItems.includes('requirement:ending'));
  spent = 1; f.changed.set(digest(source), digest('candidate bytes replaced'));
  await assert.rejects(f.judge(target), error => error.code === 'director_film_review_evidence_missing' && error.missingItems.includes('requirement:ending'));
  const claimedReplacement = f.project;
  claimedReplacement.authoring.requirements[0].evidence.executionChecks[1].sourceRevision = digest('candidate bytes replaced');
  claimedReplacement.authoring.planRequestTrace = { fingerprint: directorRequestTrace(claimedReplacement).fingerprint };
  f.db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(claimedReplacement), f.id);
  await assert.rejects(f.judge(target), error => error.code === 'director_film_review_evidence_missing' && error.missingItems.includes('requirement:ending'));
  const beforeBudget = f.project; beforeBudget.authoring.requirements[0].evidence.executionChecks = [{ kind: 'budget', maximum: 10, unit: 'GPU-seconds' }];
  beforeBudget.authoring.planRequestTrace = { fingerprint: directorRequestTrace(beforeBudget).fingerprint };
  f.db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(beforeBudget), f.id);
  await assert.rejects(f.judge(target), error => error.code === 'director_film_review_evidence_missing' && error.missingItems.includes('requirement:ending'));
  assert.equal(f.owner.page(f.id, 'reviews').total, 1, 'Unsupported budget assertions and changed owner facts never create a passing review.');
});

test('a new native submission after review invalidates current execution requirement evidence without rewriting old judgment', async t => {
  const f = await fixture(t), value = f.project; let spent = 0;
  f.execution.summary = () => ({ policy: { spent, reserved: 0 } });
  value.authoring.requirements[0].evidence = { modalities: ['execution-history'], executionChecks: [{ kind: 'max-native-submissions', maximum: 0 }] };
  value.authoring.planRequestTrace = { fingerprint: directorRequestTrace(value).fingerprint };
  f.db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), f.id);
  await f.edit(); const op = await f.rendered();
  for (const placement of directorFilmEdit(f.project).placements) await f.judge({ kind: 'placement', placementId: placement.id });
  await f.judge({ kind: 'boundary', renderOperationId: op.id, leftPlacementId: 'p0', rightPlacementId: 'p1' });
  const whole = await f.judge({ kind: 'render', operationId: op.id });
  const delivered = await f.owner.deliver(f.id, f.input({ renderOperationId: op.id }), actor);
  assert.equal((await f.owner.currentState(f.id)).completed, true);
  const candidate = { ...[...f.candidates.values()][0], id: randomUUID(), candidateId: 'later', accounting: 'spent', dispatchPrepared: true };
  f.db.prepare('INSERT INTO director_external_operations VALUES(?,?,?,?)').run(candidate.id, f.id, candidate.candidateId, JSON.stringify(candidate)); spent = 1;
  const state = await f.owner.currentState(f.id); assert.equal(state.recordedCompleted, true); assert.equal(state.completed, false); assert.equal(state.currentOutput.status, 'current-review-basis-changed');
  await assert.rejects(f.owner.deliver(f.id, f.input({ renderOperationId: op.id }), actor), error => error.code === 'director_film_delivery_review_required');
  assert.ok(JSON.parse(f.db.prepare('SELECT payload FROM director_external_reviews WHERE id=?').get(whole.judgment.id).payload).items.every(item => item.result === 'pass'));
  assert.equal(JSON.parse(f.db.prepare('SELECT payload FROM director_external_deliveries WHERE id=?').get(delivered.delivery.id).payload).completed, true);
});

test('technical audio stream absence uses current render measurement without claiming listening or treating an audio stream as silence', async t => {
  for (const hasAudio of [false, true]) {
    const f = await fixture(t, { hasAudio }), value = f.project;
    value.authoring.requirements[0].evidence = { modalities: ['execution-history'], executionChecks: [{ kind: 'audio-stream-absence' }] };
    value.authoring.planRequestTrace = { fingerprint: directorRequestTrace(value).fingerprint };
    f.db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), f.id);
    await f.edit(); const op = await f.rendered(), target = { kind: 'render', operationId: op.id };
    const proof = await f.evidenceFor(target), item = proof.evidence.profile.items.find(item => item.id === 'requirement:ending');
    assert.equal(item.serverCheck.checks[0].actualHasAudio, hasAudio);
    assert.equal(item.serverCheck.result, hasAudio ? 'fail' : 'pass');
    assert.equal(f.caps.audio, 'unverified');
    if (hasAudio) await assert.rejects(f.judge(target), error => error.code === 'director_film_review_evidence_missing' && error.missingItems.includes('requirement:ending'));
    else {
      const judged = await f.judge(target), retained = JSON.parse(f.db.prepare('SELECT payload FROM director_external_reviews WHERE id=?').get(judged.judgment.id).payload);
      assert.equal(retained.executionHistory.requirements[0].result, 'pass');
      assert.equal(retained.perceptionVerifiedByServer, false);
    }
  }
});

test('reference preservation verifies original same-work pinned image bytes and cannot relabel a changed current image as the original', async t => {
  const original = Buffer.from('original owned image A'), replaced = Buffer.from('replaced image B'), sha = bytes => createHash('sha256').update(bytes).digest('hex');
  let bytes = original, inaccessible = false;
  const f = await fixture(t, { readSourceImage: async (environmentId, sourceId) => {
    assert.equal(environmentId, 'env_one'); assert.equal(sourceId, 'original_source');
    if (inaccessible) throw failure(403);
    return { id: sourceId, kind: 'source', width: 64, height: 64, size: bytes.length, digest: sha(bytes), buffer: bytes };
  } }), value = f.project;
  value.references = [{ id: 'original_reference', sourceId: 'original_source' }];
  value.authoring.referenceReceipts = [{ referenceId: 'original_reference', sourceId: 'original_source', environmentId: 'env_one', revision: sha(original), width: 64, height: 64 }];
  value.authoring.requirements[0].evidence = { modalities: ['execution-history'], executionChecks: [{ kind: 'preserve-reference', referenceId: 'original_reference', sourceRevision: sha(original) }] };
  value.authoring.planRequestTrace = { fingerprint: directorRequestTrace(value).fingerprint };
  f.db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), f.id);
  await f.edit(); const op = await f.rendered(), target = { kind: 'render', operationId: op.id }, accepted = await f.judge(target);
  const retained = f.db.prepare('SELECT payload FROM director_external_reviews WHERE id=?').get(accepted.judgment.id).payload;
  assert.equal(JSON.parse(retained).executionHistory.requirements[0].checks[0].actualSourceRevision, sha(original));
  bytes = replaced;
  await assert.rejects(f.judge(target), error => error.code === 'director_film_review_evidence_missing' && error.missingItems.includes('requirement:ending'));
  const changed = f.project; changed.authoring.requirements[0].evidence.executionChecks[0].sourceRevision = sha(replaced);
  changed.authoring.planRequestTrace = { fingerprint: directorRequestTrace(changed).fingerprint };
  f.db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(changed), f.id);
  await assert.rejects(f.judge(target), error => error.code === 'director_film_review_evidence_missing' && error.missingItems.includes('requirement:ending'));
  changed.authoring.requirements[0].evidence.executionChecks[0] = { kind: 'preserve-reference', referenceId: 'foreign_reference', sourceRevision: sha(original) };
  f.db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(changed), f.id);
  await assert.rejects(f.judge(target), error => error.code === 'director_film_review_evidence_missing' && error.missingItems.includes('requirement:ending'));
  changed.authoring.requirements[0].evidence.executionChecks[0].referenceId = 'original_reference'; bytes = original; inaccessible = true;
  f.db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(changed), f.id);
  await assert.rejects(f.judge(target), error => error.code === 'director_film_review_evidence_missing' && error.missingItems.includes('requirement:ending'));
  assert.equal(f.db.prepare('SELECT payload FROM director_external_reviews WHERE id=?').get(accepted.judgment.id).payload, retained);
});

test('structured Film judgment keeps review guidance while an uncertain observation saves without any repair-choice or alternatives', async t => {
  const f = await fixture(t), value = f.project, guidance = clone(value.authoring.appliedGuidance);
  delete value.authoring.appliedGuidance;
  f.db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), f.id);
  const target = { kind: 'candidate', operationId: [...f.candidates.keys()][0] }, proof = await f.evidenceFor(target);
  const base = { target, basisFingerprint: proof.evidence.basisFingerprint, profileVersion: proof.evidence.profile.id, evidenceIds: [proof.evidence.id],
    consumption: { method: 'ordered-frames', parts: [{ evidenceId: proof.evidence.id, partIndices: [0, 1] }] },
    items: proof.evidence.profile.items.map(item => ({ id: item.id, result: 'pass', observed: 'Exact mock observation; not real service perception.' })) };
  await assert.rejects(f.owner.reviewSave(f.id, f.input(base), actor), error => error.code === 'director_film_guidance_required');
  const passing = await f.owner.reviewSave(f.id, f.input({ ...base, appliedGuidance: guidance }), actor);
  const items = base.items.map(item => ({ ...item, result: item.id === 'intended-action' ? 'uncertain' : item.result }));
  const reviewOnly = { ...guidance, topics: guidance.topics.filter(item => item.topic === 'film-review') };
  const saved = await f.owner.reviewSave(f.id, f.input({ ...base, items, appliedGuidance: reviewOnly }), actor);
  const retained = JSON.parse(f.db.prepare('SELECT payload FROM director_external_reviews WHERE id=?').get(saved.judgment.id).payload);
  assert.equal(Object.hasOwn(retained, 'repairDecisions'), false); assert.equal(retained.items.find(item => item.id === 'intended-action').result, 'uncertain');
  assert.equal(retained.appliedGuidance.topics.some(item => item.topic === 'repair-choice'), false);
  assert.ok(JSON.parse(f.db.prepare('SELECT payload FROM director_external_reviews WHERE id=?').get(passing.judgment.id).payload).items.every(item => item.result === 'pass'));
  assert.equal(f.calls.filter(item => item === 'start').length, 0, 'A stop decision records the result without starting generation or render.');
});

async function completeFixture(f) {
  await f.edit(); const op = await f.rendered();
  for (const placement of directorFilmEdit(f.project).placements) await f.judge({ kind: 'placement', placementId: placement.id });
  await f.judge({ kind: 'boundary', renderOperationId: op.id, leftPlacementId: 'p0', rightPlacementId: 'p1' });
  await f.judge({ kind: 'render', operationId: op.id });
  const result = await f.owner.deliver(f.id, f.input({ renderOperationId: op.id }), actor);
  return { op, delivery: result.delivery };
}
async function observeWithoutRepair(f, target, result = 'uncertain') {
  const proof = await f.evidenceFor(target, 'temporal', false), guidance = await createDirectorMcpGuidance().read({ topic: 'film-review' });
  return f.owner.reviewSave(f.id, f.input({ target, basisFingerprint: proof.evidence.basisFingerprint, profileVersion: proof.evidence.profile.id,
    appliedGuidance: guidance.appliedGuidance, evidenceIds: [], consumption: { method: 'ordered-frames', parts: [] },
    items: proof.evidence.profile.items.map(item => ({ id: item.id, result, observed: 'A new defect or measurement uncertainty is retained before a repair can be chosen.' })) }), actor);
}
async function repairFor(f, judgmentId, chosenAction) {
  const record = JSON.parse(f.db.prepare('SELECT payload FROM director_external_reviews WHERE id=?').get(judgmentId).payload);
  const guidance = await createDirectorMcpGuidance().read({ topic: 'repair-choice' });
  return [{ judgmentId, appliedGuidance: guidance.appliedGuidance,
    decisions: record.items.filter(item => ['fail', 'uncertain'].includes(item.result)).map(item => ({ defectId: item.id,
      options: [{ action: chosenAction, assessment: 'This scoped action preserves the required source and addresses the exact observation.' },
        { action: 'stop', assessment: 'Keep the uncertain result if the scoped correction cannot be justified.' }],
      chosenAction, reason: 'Choose the scoped action from these alternatives based on this exact retained defect.' })) }];
}

test('new unplanned fail and uncertain observations invalidate each current used target without mutating the historical delivery', async t => {
  for (const result of ['fail', 'uncertain']) for (const kind of ['placement', 'boundary', 'render']) await t.test(result + ':' + kind, async t => {
    const f = await fixture(t), { op, delivery } = await completeFixture(f);
    const original = f.db.prepare('SELECT payload FROM director_external_deliveries WHERE id=?').get(delivery.id).payload;
    const target = kind === 'placement' ? { kind, placementId: 'p0' } : kind === 'boundary'
      ? { kind, renderOperationId: op.id, leftPlacementId: 'p0', rightPlacementId: 'p1' } : { kind, operationId: op.id };
    const observed = await observeWithoutRepair(f, target, result), retained = JSON.parse(f.db.prepare('SELECT payload FROM director_external_reviews WHERE id=?').get(observed.judgment.id).payload);
    assert.equal(retained.completionImpact.affectsCurrentCompletion, true); assert.equal(retained.repairDecisions, undefined);
    assert.equal(f.owner.state(f.id).completed, false); assert.equal((await f.owner.currentState(f.id)).completed, false);
    assert.deepEqual(f.owner.state(f.id).unresolvedObservationIds, [observed.judgment.id]);
    await f.restart(); assert.equal(f.owner.state(f.id).recordedCompleted, true); assert.equal(f.owner.state(f.id).completed, false);
    assert.equal(f.db.prepare('SELECT payload FROM director_external_deliveries WHERE id=?').get(delivery.id).payload, original);
  });
});

test('an unused candidate failure does not invalidate the current completed edit or create a completion blocker', async t => {
  const f = await fixture(t), { op } = await completeFixture(f), unused = clone([...f.candidates.values()][0]);
  unused.id = randomUUID(); unused.candidateId = 'unused'; unused.result.promptId = 'unused_prompt'; f.candidates.set(unused.id, unused);
  const observed = await observeWithoutRepair(f, { kind: 'candidate', operationId: unused.id }, 'fail');
  assert.ok(observed.judgment.id); assert.equal(f.owner.state(f.id).completed, true); assert.deepEqual(f.owner.state(f.id).unresolvedObservationIds, []);
  assert.equal((await f.owner.currentState(f.id)).completed, true); assert.equal(directorFilmEdit(f.project).currentRenderOperationId, op.id);
});

test('unrelated editing is allowed while a new basis or new pass cannot launder an unresolved applicable failure', async t => {
  const f = await fixture(t), { op } = await completeFixture(f), observed = await observeWithoutRepair(f, { kind: 'placement', placementId: 'p0' });
  await f.judge({ kind: 'placement', placementId: 'p0' });
  await assert.rejects(f.owner.deliver(f.id, f.input({ renderOperationId: op.id }), actor), error => error.code === 'director_film_repair_unresolved');
  const placements = directorFilmEdit(f.project).placements.map(({ source, ...item }) => ({ ...item, ...(item.id === 'p1' ? { sourceOut: 3 } : {}) }));
  await f.owner.editSave(f.id, f.input({ reason: 'Edit only the unrelated second shot.', placements }), actor);
  assert.ok(f.owner.state(f.id).unresolvedObservationIds.includes(observed.judgment.id));
  const next = await f.rendered();
  for (const placement of directorFilmEdit(f.project).placements) await f.judge({ kind: 'placement', placementId: placement.id });
  await f.judge({ kind: 'boundary', renderOperationId: next.id, leftPlacementId: 'p0', rightPlacementId: 'p1' });
  await f.judge({ kind: 'render', operationId: next.id });
  await assert.rejects(f.owner.deliver(f.id, f.input({ renderOperationId: next.id }), actor), error => error.code === 'director_film_repair_unresolved');
  const repairs = await repairFor(f, observed.judgment.id, 'reuse');
  const request = f.input({ target: { kind: 'render', operationId: next.id } });
  await f.judge(request.target, 'pass', { repairs });
  const delivered = await f.owner.deliver(f.id, f.input({ renderOperationId: next.id }), actor);
  assert.equal(delivered.delivery.completed, true); assert.deepEqual(f.owner.state(f.id).unresolvedObservationIds, []);
  await f.restart(); assert.equal(f.owner.state(f.id).completed, true);
  const newObservation = await observeWithoutRepair(f, { kind: 'render', operationId: next.id });
  assert.deepEqual(f.owner.state(f.id).unresolvedObservationIds, [newObservation.judgment.id], 'A later new failure does not rewrite the closed historical repair into a second unresolved defect.');
  const historical = f.owner.state(f.id).observations.find(item => item.judgmentId === observed.judgment.id);
  assert.equal(historical.resolved, true); assert.match(historical.resolutionScope, /not-current-file-validity/);
});

test('changing a known failed placement requires its exact compared repair plan before any edit is committed', async t => {
  const f = await fixture(t); await completeFixture(f); const observed = await observeWithoutRepair(f, { kind: 'placement', placementId: 'p0' }, 'fail');
  const before = f.project, placements = directorFilmEdit(before).placements.map(({ source, ...item }) => ({ ...item, ...(item.id === 'p0' ? { sourceIn: .25 } : {}) }));
  const body = f.input({ reason: 'Trim the known failed first use.', placements });
  await assert.rejects(f.owner.editSave(f.id, body, actor), error => error.code === 'director_film_repair_plan_required' && error.requiredRepairs[0].judgmentId === observed.judgment.id);
  assert.deepEqual(f.project, before);
  const repairs = await repairFor(f, observed.judgment.id, 'trim');
  const unchanged = directorFilmEdit(before).placements.map(({ source, ...item }) => item);
  await assert.rejects(f.owner.editSave(f.id, f.input({ reason: 'Claim a trim without changing the range.', placements: unchanged, repairs }), actor), error => error.code === 'director_film_repair_plan_required');
  await assert.rejects(f.owner.editSave(f.id, { ...body, repairs: [{ ...repairs[0], decisions: repairs[0].decisions.map(item => ({ ...item, options: item.options.slice(0, 1) })) }] }, actor), error => error.code === 'director_film_repair_plan_required');
  const exact = { ...body, repairs }, result = await f.owner.editSave(f.id, exact, actor), revision = f.project.revision;
  assert.equal(result.reused, false); assert.ok(f.owner.state(f.id).unresolvedObservationIds.includes(observed.judgment.id), 'A repair plan alone is not a passing review.');
  await f.restart(); const replay = await f.owner.editSave(f.id, exact, actor); assert.equal(replay.reused, true); assert.equal(f.project.revision, revision);
});

test('a real compared trim resolves only after the changed use is present in a saved and reviewed render', async t => {
  const f = await fixture(t); await completeFixture(f);
  const observed = await observeWithoutRepair(f, { kind: 'placement', placementId: 'p0' }, 'fail');
  const repairs = await repairFor(f, observed.judgment.id, 'trim');
  const placements = directorFilmEdit(f.project).placements.map(({ source, ...item }) => ({ ...item, ...(item.id === 'p0' ? { sourceIn: .5 } : {}) }));
  await f.owner.editSave(f.id, f.input({ reason: 'Remove the defective source opening.', placements, repairs }), actor);
  assert.ok(f.owner.state(f.id).unresolvedObservationIds.includes(observed.judgment.id));
  const next = await f.rendered();
  for (const placement of directorFilmEdit(f.project).placements) await f.judge({ kind: 'placement', placementId: placement.id });
  await f.judge({ kind: 'boundary', renderOperationId: next.id, leftPlacementId: 'p0', rightPlacementId: 'p1' });
  await f.judge({ kind: 'render', operationId: next.id });
  assert.deepEqual(f.owner.state(f.id).unresolvedObservationIds, []);
  const delivered = await f.owner.deliver(f.id, f.input({ renderOperationId: next.id }), actor); assert.equal(delivered.delivery.completed, true);
});

test('a positive reassessment of an unrelated placement cannot stand in for the linked defect target', async t => {
  const f = await fixture(t), { op } = await completeFixture(f);
  const observed = await observeWithoutRepair(f, { kind: 'placement', placementId: 'p0' }, 'uncertain');
  const repairs = await repairFor(f, observed.judgment.id, 'reuse');
  await assert.rejects(f.judge({ kind: 'placement', placementId: 'p1' }, 'pass', { repairs }), error => error.code === 'director_film_repair_plan_required');
  await f.judge({ kind: 'placement', placementId: 'p0' }); await f.judge({ kind: 'render', operationId: op.id });
  assert.ok(f.owner.state(f.id).unresolvedObservationIds.includes(observed.judgment.id));
  await assert.rejects(f.owner.deliver(f.id, f.input({ renderOperationId: op.id }), actor), error => error.code === 'director_film_repair_unresolved');
  await f.judge({ kind: 'placement', placementId: 'p0' }, 'pass', { repairs }); await f.judge({ kind: 'render', operationId: op.id });
  const delivered = await f.owner.deliver(f.id, f.input({ renderOperationId: op.id }), actor); assert.equal(delivered.delivery.completed, true);
});

test('a rerender cannot claim a trim or candidate replacement that its render-only input never performs', async t => {
  const f = await fixture(t), { op } = await completeFixture(f);
  const observed = await observeWithoutRepair(f, { kind: 'render', operationId: op.id }, 'fail'), before = f.project;
  for (const action of ['trim', 'another-candidate', 'permitted-plan-change']) {
    const repairs = await repairFor(f, observed.judgment.id, action);
    await assert.rejects(f.owner.render(f.id, f.input({ options: { format: 'mp4' }, repairs }), actor), error => error.code === 'director_film_repair_plan_required');
  }
  assert.deepEqual(f.project, before); assert.equal(f.calls.filter(item => item === 'start').length, 1);
});

test('native repair admission resolves only when the succeeded repaired candidate is actually used in the reviewed render', async t => {
  for (const status of ['unknown', 'failed', 'succeeded', 'succeeded-used']) await t.test(status, async t => {
    const f = await fixture(t), { op } = await completeFixture(f);
    const observed = await observeWithoutRepair(f, { kind: 'placement', placementId: 'p0' }, 'fail');
    const repairs = await repairFor(f, observed.judgment.id, 'change-seed'), requestId = randomUUID(), operationId = randomUUID();
    const revision = f.project.revision + 1, native = { ...clone([...f.candidates.values()][0]), id: operationId, projectId: f.id, shotId: 'one', candidateId: 'unapplied-repair', status: status === 'succeeded-used' ? 'succeeded' : status };
    native.result.promptId = 'exact_repaired_native';
    f.db.prepare('INSERT INTO director_external_operations(id,project_id,candidate_id,payload) VALUES(?,?,?,?)').run(operationId, f.id, native.candidateId, JSON.stringify(native));
    f.db.prepare('INSERT INTO director_authoring_requests(request_id,project_id,kind,intent_digest,applied_revision,created_at,input_json,operation_id) VALUES(?,?,?,?,?,?,?,?)')
      .run(requestId, f.id, 'generate-shot', digest({ requestId }), revision, new Date().toISOString(), JSON.stringify({ repairs }), operationId);
    f.db.prepare("UPDATE director_projects SET payload=json_set(payload,'$.revision',?) WHERE id=?").run(revision, f.id);
    if (status === 'succeeded-used') {
      f.candidates.set(native.id, native);
      const newSource = { kind: 'job', environmentId: 'env_one', promptId: native.result.promptId, fileIndex: 0 };
      const placements = directorFilmEdit(f.project).placements.map(({ source, ...item }) => item.id === 'p0'
        ? { ...item, operationId: native.id, sourceRevision: digest(newSource) } : item);
      const editRepairs = await repairFor(f, observed.judgment.id, 'another-candidate');
      await f.owner.editSave(f.id, f.input({ reason: 'Actually select the succeeded repaired source.', placements, repairs: editRepairs }), actor);
      const next = await f.rendered();
      for (const placement of directorFilmEdit(f.project).placements) await f.judge({ kind: 'placement', placementId: placement.id });
      await f.judge({ kind: 'boundary', renderOperationId: next.id, leftPlacementId: 'p0', rightPlacementId: 'p1' });
      await f.judge({ kind: 'render', operationId: next.id });
      const state = f.owner.state(f.id); assert.deepEqual(state.unresolvedObservationIds, []);
      assert.equal(state.observations.find(item => item.judgmentId === observed.judgment.id).repairRequestId, requestId, 'The actual generation effect is verified, not only its later edit plan.');
      const delivered = await f.owner.deliver(f.id, f.input({ renderOperationId: next.id }), actor); assert.equal(delivered.delivery.completed, true);
      await f.restart(); assert.equal(f.owner.state(f.id).completed, true); return;
    }
    await f.judge({ kind: 'placement', placementId: 'p0' }); await f.judge({ kind: 'render', operationId: op.id });
    assert.ok(f.owner.state(f.id).unresolvedObservationIds.includes(observed.judgment.id));
    await assert.rejects(f.owner.deliver(f.id, f.input({ renderOperationId: op.id }), actor), error => error.code === 'director_film_repair_unresolved');
    await f.restart(); assert.ok(f.owner.state(f.id).unresolvedObservationIds.includes(observed.judgment.id));
  });
});

test('accepted legacy profile review requests replay unchanged while new legacy-profile judgments cannot pass', async t => {
  const f = await fixture(t), target = { kind: 'candidate', operationId: [...f.candidates.keys()][0] }, saved = await f.judge(target);
  const record = JSON.parse(f.db.prepare('SELECT payload FROM director_external_reviews WHERE id=?').get(saved.judgment.id).payload);
  const journal = f.db.prepare('SELECT input_json FROM director_authoring_requests WHERE request_id=?').get(record.requestId);
  const legacyInput = { ...JSON.parse(journal.input_json), profileVersion: 'external-film-review-v1' };
  const legacyReview = { ...record, profileVersion: 'external-film-review-v1', profile: { ...record.profile, id: 'external-film-review-v1' } };
  f.db.prepare('UPDATE director_external_reviews SET payload=? WHERE id=?').run(JSON.stringify(legacyReview), record.id);
  f.db.prepare('UPDATE director_authoring_requests SET intent_digest=?,input_json=? WHERE request_id=?')
    .run(digest({ kind: 'film-review', projectId: f.id, input: legacyInput }), JSON.stringify(legacyInput), record.requestId);
  const before = f.db.prepare('SELECT payload FROM director_external_reviews WHERE id=?').get(record.id).payload, revision = f.project.revision;
  await f.restart();
  const replay = await f.owner.reviewSave(f.id, legacyInput, actor); assert.equal(replay.reused, true); assert.equal(f.project.revision, revision);
  assert.equal(f.db.prepare('SELECT payload FROM director_external_reviews WHERE id=?').get(record.id).payload, before);
  await assert.rejects(f.owner.reviewSave(f.id, { ...legacyInput, requestId: randomUUID(), expectedRevision: revision }, actor), error => error.code === 'director_film_evidence_stale');
  assert.equal(f.owner.page(f.id, 'reviews').total, 1);
});

async function deliveredFixture(t) {
  const f = await fixture(t); await f.edit(); const op = await f.rendered();
  for (const placement of directorFilmEdit(f.project).placements) await f.judge({ kind: 'placement', placementId: placement.id });
  await f.judge({ kind: 'boundary', renderOperationId: op.id, leftPlacementId: 'p0', rightPlacementId: 'p1' });
  const whole = await f.judge({ kind: 'render', operationId: op.id });
  const delivered = await f.owner.deliver(f.id, f.input({ renderOperationId: op.id }), actor);
  const feedback = f.owner.feedback(f.id, f.input({ deliveryId: delivered.delivery.id, text: '두 번째 장면을 더 밝게 확인해서 수정하거나 판단 이유를 기록해줘.', time: 5 }), actor);
  return { f, op, whole, delivered, feedbackId: feedback.feedback.id };
}

test('feedback cannot be cleared by redelivery, a text-only decision, or an old review; explicit current review decisions preserve every original', async t => {
  const { f, op, whole, delivered, feedbackId } = await deliveredFixture(t), state = f.owner.state(f.id);
  const originalFeedback = f.db.prepare('SELECT payload FROM director_external_feedback WHERE id=?').get(feedbackId).payload;
  const originalDelivery = f.db.prepare('SELECT payload FROM director_external_deliveries WHERE id=?').get(delivered.delivery.id).payload;
  assert.equal(state.completed, false); assert.ok(state.nextActions.some(item => item.feedbackId === feedbackId));
  await assert.rejects(f.owner.deliver(f.id, f.input({ renderOperationId: op.id }), actor), error => error.code === 'director_film_actions_unresolved');
  await assert.rejects(f.owner.nextActionsSave(f.id, f.input({ items: [{ id: feedbackId, state: 'blocked', reason: '   \n\t' }] }), actor), error => error.statusCode === 400);
  for (const item of [{ id: feedbackId, state: 'done', reason: '확인했다.' },
    { id: feedbackId, state: 'done', reason: '기존 검수로 대신한다.', renderOperationId: op.id, reviewIds: [whole.judgment.id] }])
    await assert.rejects(f.owner.nextActionsSave(f.id, f.input({ items: [item] }), actor), error => error.code === 'director_film_action_review_required');
  for (const item of [{ id: 'unknown-task', state: 'done', reason: '없는 과제' }, { id: 'review-current-edit', state: 'done', reason: '자동 항목 우회' }])
    await assert.rejects(f.owner.nextActionsSave(f.id, f.input({ items: [item] }), actor), error => error.code === 'director_film_action_invalid');
  const reviewed = await f.judge({ kind: 'render', operationId: op.id });
  const request = f.input({ items: [{ id: feedbackId, state: 'done', reason: '피드백 이후 전체 결과를 다시 확인했고 현재 해석과 판단을 명시한다.', renderOperationId: op.id, reviewIds: [reviewed.judgment.id] }] });
  const decided = await f.owner.nextActionsSave(f.id, request, actor), decisionId = decided.decisions[0].id;
  assert.equal(decided.decisions[0].actionId, feedbackId); assert.equal((await f.owner.nextActionsSave(f.id, request, actor)).reused, true);
  const decision = await f.owner.handle({ method: 'GET', path: '/api/director/mcp/projects/' + f.id + '/next-action-decisions/' + decisionId });
  assert.equal(decision.data.kind, 'client-declared-resolution'); assert.equal(decision.data.actor.provider, 'chatgpt');
  assert.equal(decision.data.humanAttestationVerifiedByServer, false); assert.deepEqual(decision.data.reviewIds, [reviewed.judgment.id]);
  const redelivered = await f.owner.deliver(f.id, f.input({ renderOperationId: op.id }), actor);
  assert.equal(redelivered.delivery.completed, true); assert.ok(redelivered.delivery.actionResolutionIds.includes(decisionId));
  assert.equal(f.owner.state(f.id).nextActions.length, 2, 'Done tasks are retained instead of cleared.');
  assert.equal(f.owner.state(f.id, { compact: true }).nextActionCount, 0); assert.equal(f.owner.page(f.id, 'decisions').total, 3);
  assert.equal(f.db.prepare('SELECT payload FROM director_external_feedback WHERE id=?').get(feedbackId).payload, originalFeedback);
  assert.equal(f.db.prepare('SELECT payload FROM director_external_deliveries WHERE id=?').get(delivered.delivery.id).payload, originalDelivery);
  await f.restart(); assert.equal((await f.owner.nextActionsSave(f.id, request, actor)).reused, true); assert.equal(f.owner.state(f.id).completed, true);
});

test('editing preserves feedback tasks and decision insertion failure rolls back task state and the original request journal', async t => {
  const { f, op, feedbackId } = await deliveredFixture(t);
  const reviewed = await f.judge({ kind: 'render', operationId: op.id });
  const request = f.input({ items: [{ id: feedbackId, state: 'done', reason: '현재 전체 검수와 연결한다.', renderOperationId: op.id, reviewIds: [reviewed.judgment.id] }] });
  const before = clone(f.project), count = f.owner.page(f.id, 'decisions').total;
  f.db.exec("CREATE TRIGGER reject_fixture_decision BEFORE INSERT ON director_external_action_decisions BEGIN SELECT RAISE(ABORT,'fixture-decision-failed'); END");
  await assert.rejects(f.owner.nextActionsSave(f.id, request, actor), /fixture-decision-failed/);
  assert.deepEqual(f.project, before); assert.equal(f.owner.page(f.id, 'decisions').total, count);
  assert.equal(f.db.prepare('SELECT 1 FROM director_authoring_requests WHERE request_id=?').get(request.requestId), undefined);
  f.db.exec('DROP TRIGGER reject_fixture_decision');
  const concurrent = await Promise.all([f.owner.nextActionsSave(f.id, request, actor), f.owner.nextActionsSave(f.id, request, actor)]);
  assert.equal(concurrent.filter(item => item.reused).length, 1); assert.equal(f.owner.page(f.id, 'decisions').total, count + 1);
  const decisionId = concurrent.find(item => !item.reused).decisions[0].id;
  assert.ok(concurrent.find(item => item.reused).records.some(item => item.kind === 'decisions' && item.id === decisionId));
  const placements = directorFilmEdit(f.project).placements.map(item => ({ id: item.id, shotId: item.shotId, operationId: item.operationId,
    sourceRevision: item.sourceRevision, sourceIn: item.sourceIn, sourceOut: item.sourceOut - .25 }));
  await f.owner.editSave(f.id, f.input({ reason: '사용 구간을 명시 변경한다.', placements }), actor);
  assert.ok(f.owner.state(f.id).nextActions.some(item => item.feedbackId === feedbackId && item.resolutionId === decisionId));
  assert.ok(f.owner.state(f.id).nextActions.some(item => item.id === 'review-current-edit' && item.state === 'awaiting-ai'));
  const next = await f.rendered();
  await assert.rejects(f.owner.deliver(f.id, f.input({ renderOperationId: next.id }), actor), error => error.code === 'director_film_action_review_required');
  assert.equal(f.owner.state(f.id).completed, false);
});

test('Film state exposes only the trusted caller media capability and omits it from anonymous compact UI projections', async t => {
  const f = await fixture(t);
  const response = await f.owner.handle({ method: 'GET', path: '/api/director/mcp/projects/' + f.id + '/film', actor });
  assert.equal(response.data.mediaCapabilities.pixels, 'verified'); assert.equal(response.data.mediaCapabilities.temporal, 'verified');
  assert.equal(response.data.mediaCapabilities.audio, 'unverified');
  assert.equal(f.owner.state(f.id).mediaCapabilities.temporal, 'unverified');
  assert.equal(Object.hasOwn(f.owner.state(f.id, { compact: true, actor }), 'mediaCapabilities'), false);
  assert.equal(f.project.revision, 1, 'Capability projection must not change the stored work.');
});

test('candidate source lookup reads the existing media owner revision inside the work environment without writing or adopting', async t => {
  const expected = digest({ ownerProbe: 'not-the-gallery-metadata-version' }), calls = [];
  const f = await fixture(t, { media: { async probeSource(env, { source }) {
    calls.push({ env, source }); if (source.assetId === 'missing') throw failure(404);
    return { sourceRevision: expected, measurement: { width: 256, height: 128, fps: 24, duration: 2, hasAudio: false }, internalPath: 'private-file-path' };
  } } });
  const response = await f.owner.handle({ method: 'GET', path: '/api/director/mcp/projects/' + f.id + '/candidate-sources/registered_video', actor });
  assert.equal(response.data.sourceRevision, expected); assert.equal(response.data.revisionKind, 'opaque-media-owner-source-revision');
  assert.deepEqual(response.data.measurement, { width: 256, height: 128, fps: 24, duration: 2, hasAudio: false });
  assert.deepEqual(calls, [{ env: 'env_one', source: { kind: 'asset', assetId: 'registered_video' } }]);
  assert.equal(JSON.stringify(response).includes('private-file-path'), false); assert.equal(f.project.revision, 1);
  assert.equal(f.owner.page(f.id, 'candidates').total, 0); assert.equal(f.db.prepare('SELECT count(*) AS count FROM director_authoring_requests').get().count, 0);
  await assert.rejects(f.owner.candidateSourceGet(f.id, '../private-file'), error => error.statusCode === 400);
  await assert.rejects(f.owner.candidateSourceGet(f.id, 'missing'), error => error.statusCode === 404);
  await assert.rejects(f.owner.handle({ method: 'GET', path: '/api/director/mcp/projects/' + f.id + '/candidate-sources/registered_video', query: new URLSearchParams({ path: 'private' }) }), error => error.statusCode === 400);
});

test('unissued native parts, sparse samples and unverified temporal capability cannot claim motion pass', async t => {
  const f = await fixture(t); await f.edit(); const target = { kind: 'placement', placementId: 'p0' };
  await assert.rejects(f.judge(target, 'pass', { readParts: false }), error => error.code === 'director_film_review_evidence_missing');
  await assert.rejects(f.judge(target, 'pass', { kind: 'frames' }), error => error.code === 'director_film_review_evidence_missing');
  f.caps.temporal = 'unverified'; await assert.rejects(f.judge(target), error => error.code === 'director_film_review_evidence_missing');
  const uncertain = await f.judge(target, 'uncertain'); assert.equal(uncertain.judgment.perceptionVerifiedByServer, false);
  assert.equal(f.owner.page(f.id, 'reviews').total, 1);
});

test('empty audio instructions cannot bypass actual audio review and missing planned sound remains a blocking uncertainty', async t => {
  const f = await fixture(t, { hasAudio: true }); await f.edit();
  await assert.rejects(f.judge({ kind: 'placement', placementId: 'p0' }), error => error.missingItems.includes('audio-intent'));
  const missing = await fixture(t); await missing.edit(); const value = missing.project; value.plan.shots[0].sound.ambience = 'Footsteps.';
  missing.db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), missing.id);
  await assert.rejects(missing.judge({ kind: 'placement', placementId: 'p0' }), error => error.missingItems.includes('audio-intent'));
  assert.equal(missing.owner.state(missing.id).completed, false);
});

test('same request replays after later revision and across restart, and another intent or action cannot reuse its UUID', async t => {
  const f = await fixture(t), op = [...f.candidates.values()][0], target = { kind: 'candidate', operationId: op.id }, body = f.input({ target, kind: 'frames' });
  const first = await f.owner.evidencePrepare(f.id, body, actor); await f.edit(); await f.restart();
  const again = await f.owner.evidencePrepare(f.id, body, actor); assert.equal(again.reused, true); assert.equal(again.records[0].id, first.evidence.id);
  await assert.rejects(f.owner.evidencePrepare(f.id, { ...body, kind: 'temporal' }, actor), error => error.code === 'director_external_request_conflict');
  await assert.rejects(f.owner.render(f.id, { requestId: body.requestId, expectedRevision: f.project.revision, options: { format: 'mp4' } }, actor), error => error.code === 'director_external_request_conflict');
});

test('SQL journal failure rolls back the exact edit and preserves original source records', async t => {
  const f = await fixture(t); f.db.exec("CREATE TRIGGER fixture_reject BEFORE INSERT ON director_authoring_requests BEGIN SELECT RAISE(ABORT,'fixture-journal'); END;");
  await assert.rejects(f.edit(), /fixture-journal/); assert.deepEqual(f.project, f.initial); assert.equal(f.candidates.size, 2); assert.equal(f.calls.includes('start'), false);
});

test('Film owner retains exact requested range and accepts only its bounded microsecond-normalized evidence', async t => {
  const f = await fixture(t); await f.edit(); const op = await f.rendered(), source = { kind: 'asset', assetId: op.result.assetId };
  const evidence = createDirectorMcpEvidence({ media: {
    async probeCandidate() { return { width: 64, height: 64, fps: 4, duration: 8, hasAudio: false, revision: digest(source) }; },
    async temporalIndex() { return { sourceRevision: digest(source), fullFrameCoverage: true,
      frames: Array.from({ length: 32 }, (_, index) => ({ index, time: index / 4, pts: index })) }; },
    async frameSheet() { assert.fail('The owner acceptance check does not claim actual pixel consumption.'); },
  } });
  f.evidence.prepare = evidence.prepare;
  for (const target of [{ kind: 'render', operationId: op.id }, { kind: 'boundary', renderOperationId: op.id, leftPlacementId: 'p0', rightPlacementId: 'p1' }]) {
    const body = f.input({ target, kind: 'temporal', range: { start: 0, end: 8 + 1 / 3_000_000 } }), original = clone(body);
    const accepted = await f.owner.evidencePrepare(f.id, body, actor);
    assert.deepEqual(body, original); const record = f.owner.evidenceGet(f.id, accepted.evidence.id);
    assert.equal(record.manifest.range.end, 8); assert.deepEqual(record.manifest.requestedRange, body.range);
    assert.equal(record.manifest.fullFrameCoverage, true);
    assert.deepEqual(JSON.parse(f.db.prepare('SELECT input_json FROM director_authoring_requests WHERE request_id=?').get(body.requestId).input_json), body);
  }
  const before = f.project;
  f.evidence.prepare = async value => { const manifest = await evidence.prepare(value); return { ...manifest, range: { ...manifest.range, end: 7.99 } }; };
  await assert.rejects(f.owner.evidencePrepare(f.id, f.input({ target: { kind: 'render', operationId: op.id }, kind: 'temporal' }), actor), { statusCode: 502 });
  assert.deepEqual(f.project, before); assert.equal(f.owner.state(f.id).completed, false);
});

test('uncertain render submission remains unknown after restart and never starts a second render', async t => {
  const f = await fixture(t, { unknown: true }); await f.edit(); const op = await f.rendered(); assert.equal(op.status, 'unknown'); await f.restart(); await delay(60);
  assert.equal(f.owner.operationGet(f.id, op.id).operation.status, 'unknown'); assert.equal(f.calls.filter(item => item === 'start').length, 1);
  await assert.rejects(f.owner.render(f.id, f.input({ options: { format: 'mp4' } }), actor), error => error.code === 'director_film_render_active');
});

test('asset saving failure is preserved and cannot turn render success into completed delivery', async t => {
  const options = { saveFailure: true }, f = await fixture(t, options); await f.edit(); const op = await f.rendered(); assert.equal(op.status, 'failed');
  await assert.rejects(f.owner.deliver(f.id, f.input({ renderOperationId: op.id }), actor), error => error.code === 'director_film_delivery_not_current');
  options.saveFailure = false;
  const saved = await f.owner.saveRendered(f.id, op.id, f.input({}), actor); assert.equal(saved.operation.status, 'succeeded');
  assert.ok(f.owner.operationGet(f.id, op.id).operation.result.assetId); assert.equal(f.calls.filter(item => item === 'start').length, 1);
  assert.equal(f.owner.state(f.id).completed, false);
});

test('registered asset adoption is owned, immutable, idempotent and never masquerades as native generation', async t => {
  const f = await fixture(t), assetId = 'registered_video', sourceRevision = digest({ kind: 'asset', assetId });
  const body = f.input({ assetId, sourceRevision, shotId: 'one', candidateId: 'adopted_one', purpose: '기존 결과를 재사용' });
  const accepted = await f.owner.adopt(f.id, body, actor); assert.equal(accepted.candidate.origin, 'registered-asset-adoption'); assert.equal(f.calls.includes('start'), false);
  assert.equal((await f.owner.adopt(f.id, body, actor)).operation.id, accepted.candidateOperationId);
  await assert.rejects(f.owner.adopt(f.id, f.input({ ...body, requestId: randomUUID(), expectedRevision: f.project.revision })), error => error.code === 'director_external_candidate_conflict');
  const result = await f.owner.editSave(f.id, f.input({ reason: '채택 원본 사용', placements: [{ id: 'adopted', shotId: 'one', operationId: accepted.candidateOperationId, sourceRevision, sourceIn: 1, sourceOut: 3 }] }), actor);
  assert.equal(result.film.placements[0].source.kind, 'asset'); assert.equal(f.candidates.size, 2);
});

test('changed criteria invalidate earlier evidence while a new judgment can reuse the good original and preserve its failed history', async t => {
  const f = await fixture(t); await f.edit(); const target = { kind: 'placement', placementId: 'p0' };
  const old = await f.judge(target, 'fail'), proof = await f.evidenceFor(target);
  const value = f.project; value.revision++; value.plan.shots[0].action = 'The same source is accepted under this revised intended action.';
  f.db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), f.id);
  await assert.rejects(f.owner.reviewSave(f.id, f.input({ target, basisFingerprint: proof.evidence.basisFingerprint, profileVersion: proof.evidence.profile.id, evidenceIds: [proof.evidence.id],
    consumption: { method: 'ordered-frames', parts: [{ evidenceId: proof.evidence.id, partIndices: [0, 1] }] }, items: proof.evidence.profile.items.map(item => ({ id: item.id, result: 'pass', observed: 'Old source proof' })) }), actor), error => error.code === 'director_film_evidence_stale');
  const current = await f.judge(target, 'pass'); assert.notEqual(current.judgment.basisFingerprint, old.judgment.basisFingerprint);
  assert.equal(f.owner.page(f.id, 'reviews').total, 2); assert.equal(f.calls.includes('start'), false); assert.equal(f.candidates.size, 2);
  assert.equal(f.db.prepare('SELECT payload FROM director_external_reviews WHERE id=?').get(old.judgment.id).payload.includes('"result":"fail"'), true);
});

test('evidence consumption belongs to its issued connection and strict Film routes reject unadvertised authority', async t => {
  const f = await fixture(t); await f.edit(); const target = { kind: 'placement', placementId: 'p0' }, proof = await f.evidenceFor(target);
  const body = f.input({ target, basisFingerprint: proof.evidence.basisFingerprint, profileVersion: proof.evidence.profile.id, evidenceIds: [proof.evidence.id],
    consumption: { method: 'ordered-frames', parts: [{ evidenceId: proof.evidence.id, partIndices: [0, 1] }] }, items: proof.evidence.profile.items.map(item => ({ id: item.id, result: 'pass', observed: 'Claimed pixels' })) });
  await assert.rejects(f.owner.reviewSave(f.id, body), error => error.code === 'director_film_review_evidence_missing');
  await assert.rejects(f.owner.reviewSave(f.id, { ...body, actor }), error => error.statusCode === 400);
  assert.throws(() => f.owner.page(f.id, '__proto__'), error => error.statusCode === 400);
  await assert.rejects(f.owner.handle({ method: 'GET', path: '/api/director/mcp/projects/' + f.id + '/film', query: new URLSearchParams({ unsafe: 'true' }) }), error => error.statusCode === 400);
  const metadata = f.owner.evidenceGet(f.id, proof.evidence.id, { offset: 1, limit: 1 }); assert.equal(metadata.manifest.parts.length, 1); assert.equal(metadata.manifest.partPage.total, 2);
});

test('reviewed visual ranges derive exact cached references and failed work commits retain orphan cache receipts', async t => {
  const f = await fixture(t); await f.edit(); const target = { kind: 'placement', placementId: 'p0' };
  const body = () => f.input({ placementId: 'p0', referenceId: 'endpoint_ref', edge: 'end', targetShotId: 'two', purpose: '이전 사용 구간 끝을 다음 컷 참조로 사용' });
  await assert.rejects(f.owner.referencePrepare(f.id, body(), actor), error => error.code === 'director_film_reference_review_required');
  await f.judge(target); const input = body(), before = f.project;
  f.db.exec("CREATE TRIGGER fixture_reference_reject BEFORE INSERT ON director_authoring_requests WHEN NEW.kind='film-reference' BEGIN SELECT RAISE(ABORT,'fixture-reference-journal'); END;");
  await assert.rejects(f.owner.referencePrepare(f.id, input, actor), /fixture-reference-journal/); assert.deepEqual(f.project, before);
  assert.equal(f.owner.referenceGet(f.id, input.requestId).status, 'orphan-cache-preserved');
  f.db.exec('DROP TRIGGER fixture_reference_reject');
  const accepted = await f.owner.referencePrepare(f.id, input, actor); assert.equal(f.calls.filter(item => item === 'derive').length, 1);
  assert.equal(accepted.dependency.sourceRevision, before.authoring.film.placements[0].sourceRevision);
  assert.equal(accepted.dependency.revision, accepted.cacheReceipt.revision); assert.equal(f.project.references.length, 1);
  assert.ok(f.project.plan.shots[1].referenceIds.includes('endpoint_ref')); assert.equal(f.project.authoring.originalRequest, f.initial.authoring.originalRequest);
  assert.equal((await f.owner.referencePrepare(f.id, input, actor)).reused, true);
});

test('the real Director service projects Film state and recovers an adopted candidate through the original global request journal', async t => {
  const f = await fixture(t), service = await createDirectorService({ dataDir: join(f.directory, 'service-integration'), externalFilm: { media: f.media, evidence: f.evidence },
    runtime: { generate() { assert.fail('No local writer fallback'); }, status() { assert.fail('No hidden local writer status dependency'); } }, pollMs: 50 });
  try {
    const created = await service.mcpAuthoring.create({ requestId: randomUUID(), genre: 'film', inputMode: 'blank', originalRequest: '실제 Director 서비스에서 원문 보존', environmentId: 'env_one', targetSeconds: 8 });
    const id = created.project.id;
    assert.equal(created.project.capabilities.completed, false); assert.equal(created.project.capabilities.completionRecording, true);
    assert.equal(created.project.capabilities.completion, 'gated');
    await service.mcpAuthoring.save(id, { requestId: randomUUID(), expectedRevision: 1,
      story: { title: '빛', synopsis: '빛이 방을 채운다.', bible: '빈 방', script: '빛이 들어온다.', endingPrompt: 'The room is bright.', characters: [],
        locations: [{ id: 'room', name: '방', description: '빈 방' }], beats: [{ id: 'light', title: '빛', description: '빛이 들어온다.', cause: '아침', result: '방이 밝다.', weight: 1, characterIds: [], locationId: 'room' }] },
      plan: { shots: ['one', 'two'].map(id => ({ id, prompt: 'Light enters an empty room.', duration: 4, connection: 'cut', beatId: 'light', characterIds: [], locationId: 'room', startState: 'Dark room', action: 'Light enters.', endState: 'Bright room', dialogue: [], sound: {} })) } });
    const assetId = 'registered_video', requestId = randomUUID();
    const response = await service.handle({ method: 'POST', path: '/api/director/mcp/projects/' + id + '/candidates', actor,
      body: { requestId, expectedRevision: 2, assetId, sourceRevision: digest({ kind: 'asset', assetId }), shotId: 'one', candidateId: 'adopted', purpose: '기존 영상 채택' } });
    const record = service.mcpAuthoring.request(requestId, { includeInput: true });
    assert.equal(record.operation.id, response.data.candidateOperationId); assert.equal(record.operation.origin, 'registered-asset-adoption');
    const read = await service.read(id); assert.equal(read.externalFilm.counts.candidates, 1); assert.equal(read.externalFilm.completed, false);
    const resume = service.mcpAuthoring.resume(id, 2); assert.equal(resume.changeHistoryComplete, true); assert.equal(resume.changes.items[0].actor.provider, 'chatgpt');
    const changes = await service.handle({ method: 'GET', path: '/api/director/mcp/projects/' + id + '/changes', query: new URLSearchParams({ afterRevision: '2' }) });
    assert.equal(changes.data.historyComplete, true); assert.equal(changes.data.items.length, 1);
    const other = await service.mcpAuthoring.create({ requestId: randomUUID(), genre: 'film', inputMode: 'blank', originalRequest: '다른 작품', environmentId: 'env_one' });
    await assert.rejects(service.handle({ method: 'GET', path: '/api/director/mcp/projects/' + other.project.id + '/candidates/' + response.data.candidateOperationId }), error => error.statusCode === 403);
  } finally { await service.close(); }
});
