import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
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

const actor = managedChatGptActor();
const clone = value => structuredClone(value);
const failure = (statusCode, message = 'Fixture owner rejection') => Object.assign(Error(message), { statusCode });
async function fixture(t, options = {}) {
  const parent = await ensureDevelopmentDirectory(undefined, 'runs', 'director-mcp-stage-b3-2026-10-22', 'owner-tests'), directory = await mkdtemp(join(parent, 'data-'));
  const db = new DatabaseSync(join(directory, 'director.sqlite3'));
  db.exec(`CREATE TABLE director_projects(id TEXT PRIMARY KEY,payload TEXT NOT NULL);
    CREATE TABLE director_authoring_requests(request_id TEXT PRIMARY KEY,project_id TEXT NOT NULL,kind TEXT NOT NULL,intent_digest TEXT NOT NULL,applied_revision INTEGER NOT NULL,created_at TEXT NOT NULL,input_json TEXT NOT NULL,operation_id TEXT);
    CREATE TABLE director_external_operations(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,candidate_id TEXT NOT NULL,payload TEXT);`);
  const id = 'director_' + randomUUID(), shots = ['one', 'two'].map(shotId => ({ id: shotId, action: 'A light crosses the empty room.', characterIds: [], dialogue: [], sound: { ambience: '', effects: '', music: '' } }));
  const initial = { id, revision: 1, name: 'Fixture film', environmentId: 'env_one', story: { title: 'Light', endingPrompt: 'The empty room is bright.' }, plan: { shots }, deletedAt: null,
    references: [], authoring: { mode: 'external-mcp', genre: 'film', originalRequest: '사용자 원문 그대로', referenceReceipts: [], requirements: [{ id: 'ending', kind: 'required', text: '방이 밝아짐' }] } };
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
  const serviceOptions = { db, persist, stored, assertOpen() {}, execution: { operationGet(opId) { if (!candidates.has(opId)) throw failure(404); return { operation: clone(candidates.get(opId)) }; } }, media, evidence, pollMs: 50 };
  let owner = createDirectorMcpFilm(serviceOptions);
  t.after(async () => { await owner.close(); db.close(); const child = relative(parent, directory); assert.ok(child && !child.startsWith('..') && !isAbsolute(child)); await rm(directory, { recursive: true, force: true }); });
  const input = extra => ({ requestId: randomUUID(), expectedRevision: stored(id).revision, ...extra });
  return { id, db, directory, initial, caps, calls, media, evidence, changed, candidates, get owner() { return owner; }, get project() { return stored(id); }, input,
    async restart() { await owner.close(); owner = createDirectorMcpFilm(serviceOptions); },
    async edit() { return owner.editSave(id, input({ reason: '두 컷을 사용한다.', placements: [...candidates.values()].map((op, index) => ({ id: 'p' + index, shotId: op.shotId, operationId: op.id,
      sourceRevision: measure({ kind: 'job', environmentId: 'env_one', promptId: op.result.promptId, fileIndex: 0 }).revision, sourceIn: 0, sourceOut: 4 })) }), actor); },
    async rendered() { const accepted = await owner.render(id, input({ options: { format: 'mp4' } }), actor); const opId = accepted.operation.id;
      for (let attempt = 0; attempt < 50; attempt++) { const op = owner.operationGet(id, opId).operation; if (!['queued', 'running'].includes(op.status)) return op; await delay(10); } throw Error('Mock render did not finish.'); },
    async evidenceFor(target, kind = 'temporal', readParts = true) { const accepted = await owner.evidencePrepare(id, input({ target, kind }), actor), evidenceId = accepted.evidence.id;
      if (readParts) for (let index = 0; index < accepted.evidence.partCount; index++) await owner.evidencePart(id, evidenceId, index, actor); return accepted; },
    async judge(target, result = 'pass', settings = {}) { const proof = await this.evidenceFor(target, settings.kind || 'temporal', settings.readParts !== false), profile = proof.evidence.profile;
      return owner.reviewSave(id, input({ target, basisFingerprint: proof.evidence.basisFingerprint, profileVersion: profile.id, evidenceIds: [proof.evidence.id],
        consumption: { method: settings.method || 'ordered-frames', parts: [{ evidenceId: proof.evidence.id, partIndices: [0, 1] }] },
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
