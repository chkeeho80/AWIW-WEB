import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { createDirectorMcpFilm } from '../backend/director-mcp-film.mjs';
import { directorFilmEditImpact } from '../backend/director-mcp-film-impact.mjs';
import { directorFilmBasis, directorFilmRenderFingerprint, DIRECTOR_FILM_REVIEW_PROFILE } from '../backend/director-mcp-film-policy.mjs';
import { directorMcpExecutionDigest as digest } from '../backend/director-mcp-fingerprint.mjs';

const clone = value => structuredClone(value);
const revision = 'a'.repeat(64);
const placement = (id, n, start = 0, end = 4) => ({ id, shotId: 'shot_' + id,
  operationId: `a1000000-0000-4000-8000-${String(n).padStart(12, '0')}`, sourceRevision: revision, sourceIn: start, sourceOut: end,
  source: { kind: 'job', environmentId: 'env', promptId: 'prompt_' + id, fileIndex: 0 } });
function project() {
  const rows = [placement('a', 1), placement('b', 2), placement('c', 3)];
  return { id: 'director_impact_fixture', revision: 3, environmentId: 'env', name: 'Impact fixture',
    story: { title: 'Light' }, plan: { shots: ['a', 'b', 'c', 'd'].map(id => ({ id: 'shot_' + id, action: 'Light moves.', characterIds: [], dialogue: [], sound: {} })) },
    references: [], authoring: { mode: 'external-mcp', genre: 'film', originalRequest: 'Preserve the good sources.', requirements: [], derivedReferences: [],
      film: { schemaVersion: 1, editVersion: 2, placements: rows, currentRenderOperationId: null, currentDeliveryId: null, nextActions: [] } } };
}
function changed(before, rows) {
  const after = clone(before); after.authoring.film = { ...after.authoring.film, editVersion: 3, placements: rows }; return after;
}
function manifest(before, after, records = {}) { return directorFilmEditImpact({ before, after, requestId: randomUUID(), reason: 'A deliberate minimal edit.', createdAt: '2026-10-22T00:00:00Z', ...records }); }
function derived(before, id = 'a') {
  const row = before.authoring.film.placements.find(item => item.id === id), shot = before.plan.shots.find(item => item.id === row.shotId);
  return { referenceId: 'reference_' + id, sourceId: 'source_' + id, placementId: id, operationId: row.operationId,
    sourceRevision: row.sourceRevision, sourceIn: row.sourceIn, sourceOut: row.sourceOut, revision: 'b'.repeat(64),
    targetShotId: 'shot_d', edge: 'end', frameIndex: 95, time: 3.96, reviewIds: [randomUUID()],
    basisFingerprint: directorFilmBasis(before, { target: { kind: 'placement', placementId: id }, source: row.source, sourceRevision: row.sourceRevision,
      range: { start: row.sourceIn, end: row.sourceOut }, shot }) };
}

test('deleted placements, insertion, changed range and true relative reorder retain exact old/new targets and adjacent boundaries', () => {
  const before = project(), original = clone(before);
  const after = changed(before, [before.authoring.film.placements[2], { ...before.authoring.film.placements[0], sourceOut: 3 }, placement('d', 4)]);
  const result = manifest(before, after), rows = result.items.filter(item => item.kind === 'placement');
  assert.equal(result.header.changed, true); assert.equal(result.header.fromRevision, 3); assert.equal(result.header.toRevision, 4);
  assert.deepEqual(rows.find(item => item.id === 'b').reasons, ['placement-removed']); assert.equal(rows.find(item => item.id === 'b').after, null);
  assert.equal(rows.find(item => item.id === 'b').before.operationId, placement('b', 2).operationId);
  assert.ok(rows.find(item => item.id === 'a').reasons.includes('sourceOut-changed'));
  assert.ok(rows.find(item => item.id === 'a').reasons.includes('relative-order-changed'));
  assert.deepEqual(rows.find(item => item.id === 'd').reasons, ['placement-inserted']);
  const pairs = result.items.filter(item => item.kind === 'boundary');
  assert.deepEqual(pairs.map(item => [item.leftPlacementId, item.rightPlacementId, item.reasons[0]]),
    [['a', 'b', 'adjacency-removed'], ['b', 'c', 'adjacency-removed'], ['c', 'a', 'adjacency-added'], ['a', 'd', 'adjacency-added']]);
  assert.deepEqual(before, original); assert.ok(result.items.every(item => item.originalsPreserved));
  assert.equal(result.header.automaticRegeneration, false); assert.equal(result.header.sourceIntegrity, 'not-assessed-no-source-file-change');
});

test('inserting a preceding placement shifts nominal positions without pretending retained source order or source review changed', () => {
  const before = project(), after = changed(before, [placement('d', 4), ...before.authoring.film.placements]);
  const review = { id: randomUUID(), target: { kind: 'placement', placementId: 'a' },
    basisFingerprint: directorFilmBasis(before, { target: { kind: 'placement', placementId: 'a' }, source: before.authoring.film.placements[0].source,
      sourceRevision: revision, range: { start: 0, end: 4 }, shot: before.plan.shots[0] }), items: [{ result: 'pass' }] };
  const result = manifest(before, after, { reviews: [review] });
  assert.deepEqual(result.items.find(item => item.kind === 'placement' && item.id === 'a').reasons, ['nominal-timeline-start-changed']);
  assert.equal(result.items.some(item => item.kind === 'review'), false);
  assert.ok(result.items.filter(item => item.kind === 'placement').every(item => !item.reasons.includes('relative-order-changed')));
});

test('only dependencies on an actually changed current source affect retained reviews, references, generation, renders and deliveries', () => {
  const before = project(), reference = derived(before); before.authoring.derivedReferences = [reference];
  const beforeFingerprint = directorFilmRenderFingerprint(before), after = changed(before, [{ ...before.authoring.film.placements[0], sourceOut: 3 }, ...before.authoring.film.placements.slice(1)]);
  const renderId = randomUUID(), staleRender = randomUUID(), reviewId = randomUUID(), generationId = randomUUID(), deliveryId = randomUUID();
  const records = { renders: [{ id: renderId, status: 'succeeded', snapshotFingerprint: 'render-snapshot', snapshot: { renderPlanFingerprint: beforeFingerprint } },
    { id: staleRender, snapshot: { renderPlanFingerprint: 'already-old' } }],
  reviews: [{ id: reviewId, target: { kind: 'placement', placementId: 'a' }, basisFingerprint: reference.basisFingerprint, items: [{ result: 'pass' }] },
    { id: 'stale-review', target: { kind: 'placement', placementId: 'a' }, basisFingerprint: 'already-old', items: [{ result: 'fail' }] },
    { id: 'boundary-review', target: { kind: 'boundary', renderOperationId: renderId, leftPlacementId: 'a', rightPlacementId: 'b' }, items: [{ result: 'pass' }] }],
  deliveries: [{ id: deliveryId, renderOperationId: renderId, renderPlanFingerprint: beforeFingerprint, reviewIds: [reviewId] }],
  generations: [{ id: generationId, status: 'unknown', shotId: 'shot_d', snapshotFingerprint: 'generation-snapshot', snapshot: { derivedReferenceDependencies: [reference] } },
    { id: 'unrelated', status: 'succeeded', snapshot: { derivedReferenceDependencies: [{ ...reference, placementId: 'c' }] } },
    { id: 'historical-reference-consumer', status: 'succeeded', snapshot: { derivedReferenceDependencies: [{ ...reference, referenceId: 'historical' }] } }] };
  const originals = clone(records), result = manifest(before, after, records);
  for (const [kind, id] of [['review', reviewId], ['render', renderId], ['delivery', deliveryId], ['derived-reference', reference.referenceId], ['generation', generationId]])
    assert.ok(result.items.some(item => item.kind === kind && item.id === id), kind);
  assert.equal(result.items.some(item => ['already-old', staleRender, 'stale-review', 'unrelated'].includes(item.id)), false);
  const generation = result.items.find(item => item.kind === 'generation'); assert.equal(generation.status, 'unknown');
  assert.deepEqual(generation.producerIds, [reference.referenceId]); assert.equal(generation.consumerVersion, 'generation-snapshot');
  assert.equal(result.items.find(item => item.id === 'historical-reference-consumer').producerVersions[0].currentReferenceRecorded, false);
  assert.deepEqual(records, originals); assert.equal(result.header.total, result.items.length);
  assert.equal(Object.values(result.header.totals).reduce((sum, count) => sum + count, 0), result.items.length);
});

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE director_projects(id TEXT PRIMARY KEY,payload TEXT NOT NULL);
    CREATE TABLE director_authoring_requests(request_id TEXT PRIMARY KEY,project_id TEXT NOT NULL,kind TEXT NOT NULL,intent_digest TEXT NOT NULL,applied_revision INTEGER NOT NULL,created_at TEXT NOT NULL,input_json TEXT NOT NULL,operation_id TEXT);
    CREATE TABLE director_external_operations(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,candidate_id TEXT NOT NULL,payload TEXT NOT NULL);`);
  const initial = project(), id = initial.id;
  db.prepare('INSERT INTO director_projects VALUES(?,?)').run(id, JSON.stringify(initial));
  const stored = projectId => { const row = db.prepare('SELECT payload FROM director_projects WHERE id=?').get(projectId); if (!row) throw Object.assign(Error('missing'), { statusCode: 404 }); return JSON.parse(row.payload); };
  const persist = (value, options) => { db.exec('BEGIN IMMEDIATE'); try { options.beforeWrite?.(); value.revision = stored(value.id).revision + 1;
    db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), id); options.afterWrite?.(); db.exec('COMMIT'); return clone(value);
  } catch (error) { db.exec('ROLLBACK'); throw error; } };
  const candidates = [...initial.authoring.film.placements, placement('d', 4)].map(row => ({ id: row.operationId, projectId: id, candidateId: 'candidate_' + row.id,
    shotId: row.shotId, status: 'succeeded', snapshot: { environmentId: 'env', visibleRange: { start: 0, end: 4 } }, result: { promptId: row.source.promptId, fileIndex: 0 } }));
  for (const op of candidates) db.prepare('INSERT INTO director_external_operations VALUES(?,?,?,?)').run(op.id, id, op.candidateId, JSON.stringify(op));
  const unsupported = () => { throw Error('This isolated impact test must not render or generate.'); };
  const options = { db, stored, persist, assertOpen() {}, execution: { operationGet(opId) { const op = candidates.find(value => value.id === opId); if (!op) throw Object.assign(Error('missing'), { statusCode: 404 }); return { operation: clone(op) }; } },
    media: { probeSource: async () => ({ sourceRevision: revision, measurement: { width: 64, height: 64, fps: 24, duration: 4, hasAudio: false } }),
      compileRender: unsupported, startRender: unsupported, inspectRender: unsupported, cancelRender: unsupported, saveRender: unsupported, readRendered: unsupported },
    evidence: { prepare: unsupported, read: unsupported, capabilities: () => ({ pixels: 'unverified', temporal: 'unverified', audio: 'unverified', audiovisual: 'unverified' }) } };
  let owner = createDirectorMcpFilm(options);
  t.after(async () => { await owner.close(); db.close(); });
  const body = rows => ({ requestId: randomUUID(), expectedRevision: stored(id).revision, reason: 'Explicitly adjust only these uses.',
    placements: rows.map(({ source: _source, ...row }) => row) });
  return { db, id, stored, body, get owner() { return owner; }, async restart() { await owner.close(); owner = createDirectorMcpFilm(options); } };
}

test('edit impact metadata commits atomically, survives replay and restart, and deleted targets remain available in exact paginated reads', async t => {
  const f = fixture(t), before = f.stored(f.id), fingerprint = directorFilmRenderFingerprint(before), renderId = randomUUID();
  f.db.prepare('INSERT INTO director_external_film_operations VALUES(?,?,?,?)').run(renderId, f.id, 'succeeded', JSON.stringify({ id: renderId, projectId: f.id, status: 'succeeded', snapshot: { renderPlanFingerprint: fingerprint } }));
  const insertReview = f.db.prepare('INSERT INTO director_external_reviews VALUES(?,?,?)');
  for (let index = 0; index < 57; index++) insertReview.run(randomUUID(), f.id, JSON.stringify({ id: 'review_' + index, target: { kind: 'render', operationId: renderId }, items: [{ result: 'pass' }] }));
  const input = f.body([before.authoring.film.placements[0], before.authoring.film.placements[2]]);
  const response = await f.owner.editSave(f.id, input);
  assert.equal(response.impacts.changed, true); assert.ok(response.impacts.total > 50); assert.equal(response.impacts.items.length, 20);
  assert.equal(response.impacts.hasMore, true); assert.equal(response.impacts.nextOffset, 20); assert.equal(response.impacts.totals.review, 57);
  assert.equal(response.impacts.truncated, true); assert.equal(response.impacts.fullManifestRetained, true);
  const all = []; let offset = 0;
  do { const value = await f.owner.handle({ method: 'GET', path: `/api/director/mcp/projects/${f.id}/impacts/${input.requestId}`, query: { offset, limit: 13 } });
    all.push(...value.data.items); offset = value.data.nextOffset;
  } while (offset !== null);
  assert.equal(all.length, response.impacts.total); assert.equal(new Set(all.map(item => item.index)).size, all.length);
  assert.ok(all.some(item => item.kind === 'placement' && item.id === 'b' && item.after === null));
  assert.equal(f.owner.page(f.id, 'impacts').total, 1);
  const history = f.owner.page(f.id, 'impacts'); assert.equal(history.items[0].total, response.impacts.total); assert.equal(history.items[0].readReference.recordId, input.requestId);
  const later = await f.owner.editSave(f.id, f.body([...f.stored(f.id).authoring.film.placements].reverse()));
  assert.equal(later.receipt.appliedRevision, response.receipt.appliedRevision + 1);
  const replay = await f.owner.editSave(f.id, input); assert.equal(replay.reused, true); assert.deepEqual(replay.impacts, response.impacts);
  assert.equal(replay.impacts.toRevision, response.receipt.appliedRevision, 'A replay reads its original impact, not a diff against the latest edit.');
  await f.restart(); assert.deepEqual(f.owner.impactGet(f.id, input.requestId), response.impacts);
  assert.equal(f.db.prepare('SELECT count(*) AS count FROM director_external_reviews').get().count, 57, 'Historical review records are not rewritten or deleted.');
  assert.equal(f.db.prepare('SELECT count(*) AS count FROM director_external_operations').get().count, 4);
  await assert.rejects(f.owner.handle({ method: 'GET', path: `/api/director/mcp/projects/${f.id}/impacts/${input.requestId}`, query: { path: 'private' } }), { statusCode: 400 });
  await assert.rejects(f.owner.handle({ method: 'GET', path: `/api/director/mcp/projects/${f.id}/impacts/${input.requestId}`, query: { offset: -1 } }), { statusCode: 400 });
  const other = { ...before, id: 'another_work' }; f.db.prepare('INSERT INTO director_projects VALUES(?,?)').run(other.id, JSON.stringify(other));
  assert.throws(() => f.owner.impactGet(other.id, input.requestId), { statusCode: 403 });
});

test('SQL-backed generation dependency on a removed placement is named without canceling its unknown operation or deleting its cached reference', async t => {
  const f = fixture(t), before = f.stored(f.id), reference = derived(before), operationId = placement('d', 4).operationId;
  before.authoring.derivedReferences = [reference]; before.references = [{ id: reference.referenceId, sourceId: reference.sourceId }];
  f.db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(before), f.id);
  const original = JSON.parse(f.db.prepare('SELECT payload FROM director_external_operations WHERE id=?').get(operationId).payload);
  original.status = 'unknown'; original.snapshot.derivedReferenceDependencies = [reference]; original.snapshotFingerprint = 'd'.repeat(64);
  const exactPayload = JSON.stringify(original); f.db.prepare('UPDATE director_external_operations SET payload=? WHERE id=?').run(exactPayload, operationId);
  const response = await f.owner.editSave(f.id, f.body(before.authoring.film.placements.slice(1)));
  const all = f.owner.impactGet(f.id, response.impacts.id, { limit: 50 }).items;
  const dependency = all.find(item => item.kind === 'derived-reference'); assert.equal(dependency.id, reference.referenceId); assert.ok(dependency.reasons.includes('placement-removed'));
  const generation = all.find(item => item.kind === 'generation'); assert.equal(generation.id, operationId); assert.equal(generation.status, 'unknown');
  assert.deepEqual(generation.producerIds, [reference.referenceId]);
  assert.equal(f.db.prepare('SELECT payload FROM director_external_operations WHERE id=?').get(operationId).payload, exactPayload);
  assert.deepEqual(f.stored(f.id).references, before.references); assert.deepEqual(f.stored(f.id).authoring.derivedReferences, [reference]);
});

test('a failed impact row insert rolls back the edit, journal and manifest together instead of leaving an unreported mutation', async t => {
  const f = fixture(t), before = f.stored(f.id), input = f.body(before.authoring.film.placements.slice(0, 2));
  f.db.exec("CREATE TRIGGER reject_impact BEFORE INSERT ON director_external_film_impact_items BEGIN SELECT RAISE(ABORT,'fixture impact insert failure'); END;");
  await assert.rejects(f.owner.editSave(f.id, input), /fixture impact insert failure/);
  assert.deepEqual(f.stored(f.id), before); assert.equal(f.owner.page(f.id, 'impacts').total, 0);
  assert.equal(f.db.prepare('SELECT count(*) AS count FROM director_authoring_requests').get().count, 0);
  f.db.exec('DROP TRIGGER reject_impact'); const saved = await f.owner.editSave(f.id, input); assert.equal(saved.reused, false);
  assert.equal(f.owner.page(f.id, 'impacts').total, 1);
});

test('an identical edit reports no changed dependencies and preserves the exact valid current render and completed delivery', async t => {
  const f = fixture(t), value = f.stored(f.id), renderId = randomUUID(), deliveryId = randomUUID(), reviewId = randomUUID();
  value.authoring.film.currentRenderOperationId = renderId; value.authoring.film.currentDeliveryId = deliveryId;
  f.db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), f.id);
  const fingerprint = directorFilmRenderFingerprint(value), review = { id: reviewId, projectId: f.id, target: { kind: 'render', operationId: renderId },
    basisFingerprint: 'c'.repeat(64), profileVersion: DIRECTOR_FILM_REVIEW_PROFILE, items: [{ id: 'ending', result: 'pass' }] };
  const delivery = { id: deliveryId, projectId: f.id, renderOperationId: renderId, renderPlanFingerprint: fingerprint, profileVersion: DIRECTOR_FILM_REVIEW_PROFILE,
    reviewIds: [reviewId], completed: true, measurement: { duration: 12 }, sourceRevision: revision, assetId: 'retained_asset' };
  f.db.prepare('INSERT INTO director_external_reviews VALUES(?,?,?)').run(reviewId, f.id, JSON.stringify(review));
  f.db.prepare('INSERT INTO director_external_deliveries VALUES(?,?,?)').run(deliveryId, f.id, JSON.stringify(delivery));
  assert.equal(f.owner.state(f.id).completed, true);
  const response = await f.owner.editSave(f.id, f.body(value.authoring.film.placements));
  assert.equal(response.impacts.changed, false); assert.equal(response.impacts.total, 0); assert.equal(response.impacts.hasMore, false);
  assert.equal(response.film.completed, true); assert.equal(response.film.currentRenderOperationId, renderId); assert.equal(response.film.currentDeliveryId, deliveryId);
  assert.equal(f.stored(f.id).authoring.film.editVersion, 3);
  assert.equal(f.db.prepare('SELECT payload FROM director_external_deliveries WHERE id=?').get(deliveryId).payload, JSON.stringify(delivery));
});
