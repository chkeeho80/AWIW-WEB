import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createDirectorProductionHistoryArchive, createDirectorProductionHistoryArchiveReader } from '../backend/director-history-store.mjs';
import { createDirectorService } from '../backend/director.mjs';

const clone = value => structuredClone(value);
const REF = '$directorProductionHistory';
const CURRENT_REF = '$directorCurrentData';
const receipt = () => ({ id: 'old-production', status: 'canceled', error: '', tasks: [{ id: 'opening', attempts: [
  { sourceId: 'pixels', inspection: { passed: false, rawOutput: { source: ' 원문 👁\n행동 ', facts: 'Actual unchanged observation.', correction: 'Preserve the original negative.' } } },
] }] });
function memory(t) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE director_projects(id TEXT PRIMARY KEY,payload TEXT NOT NULL)');
  t.after(() => db.close());
  const archive = createDirectorProductionHistoryArchive(db);
  const save = project => {
    const prepared = archive.prepare(project);
    archive.commit(prepared, payload => db.prepare('INSERT OR REPLACE INTO director_projects(id,payload) VALUES(?,?)').run(project.id, payload));
    return JSON.parse(prepared.payload);
  };
  return { db, archive, save };
}

function currentChunk(db, projectId, value) {
  const payload = JSON.stringify(value), hash = createHash('sha256').update(payload).digest('hex');
  db.prepare('INSERT OR IGNORE INTO director_current_data(project_id,digest,payload) VALUES(?,?,?)').run(projectId, hash, payload);
  return { [CURRENT_REF]: { version: 1, projectId, digest: hash } };
}

function observedReader(db) {
  const reads = [];
  const reader = createDirectorProductionHistoryArchiveReader({ prepare(sql) {
    const statement = db.prepare(sql);
    return { get(...parameters) { reads.push({ sql, parameters }); return statement.get(...parameters); } };
  } });
  return { reader, reads };
}

test('select reads only requested ancestors and fields even when entire operation roots or nested statuses are archived', t => {
  const { archive, db } = memory(t), original = {
    id: 'owner', revision: 4, name: ' 원문 Ω ', updatedAt: '2026-10-10T04:00:00Z',
    execution: { ownerId: 'owner', status: 'running', run: { status: 'queued', diagnostics: 'R'.repeat(40000) },
      exports: [{ status: 'complete', diagnostics: 'E'.repeat(40000) }], shots: [{ unrelated: 'S'.repeat(40000) }] },
    ai: { status: 'complete', unneeded: 'A'.repeat(40000) }
  };
  const project = { ...original, execution: currentChunk(db, 'owner', original.execution),
    ai: { status: currentChunk(db, 'owner', 'complete'), unneeded: currentChunk(db, 'owner', original.ai.unneeded) } }, before = clone(project);
  const { reader, reads } = observedReader(db);
  const selected = reader.select(project, { id: true, revision: true, name: true,
    execution: { ownerId: true, status: true, run: { status: true }, exports: [{ status: true }] }, ai: { status: true } }, { currentDataFormat: 1 });
  assert.deepEqual(selected, { id: 'owner', revision: 4, name: original.name,
    execution: { ownerId: 'owner', status: 'running', run: { status: 'queued' }, exports: [{ status: 'complete' }] }, ai: { status: 'complete' } });
  assert.equal(reads.length, 2, 'Only the execution ancestor and selected status chunk are fetched.');
  assert.deepEqual(project, before);
  assert.deepEqual(archive.select(project, { execution: true }, { currentDataFormat: 1 }), { execution: original.execution });
  selected.execution.exports[0].status = 'failed';
  assert.equal(original.execution.exports[0].status, 'complete');
  const nested = { id: 'owner', execution: { ownerId: 'owner', status: 'running',
    run: currentChunk(db, 'owner', original.execution.run), exports: currentChunk(db, 'owner', original.execution.exports) } };
  assert.deepEqual(reader.select(nested, { execution: { ownerId: true, run: { status: true }, exports: [{ status: true }] } }, { currentDataFormat: 1 }),
    { execution: { ownerId: 'owner', run: { status: 'queued' }, exports: [{ status: 'complete' }] } });
});

test('select skips unrelated diagnostic and historical archives but validates any selected receipt', t => {
  const { db, save } = memory(t), original = { id: 'owner', name: 'Stored work',
    execution: { ownerId: 'owner', status: 'complete', shots: [{ qualityReview: { passed: false, rawOutput: 'Q'.repeat(40000) } }] },
    productionHistory: [{ id: 'old', fullReceipt: 'H'.repeat(40000) }] }, encoded = save(original);
  db.exec('DELETE FROM director_current_data; DELETE FROM director_production_history;');
  const { reader, reads } = observedReader(db);
  assert.deepEqual(reader.select(encoded, { id: true, name: true, execution: { ownerId: true, status: true } }, { currentDataFormat: 1 }),
    { id: 'owner', name: 'Stored work', execution: { ownerId: 'owner', status: 'complete' } });
  assert.equal(reads.length, 0, 'Skipped blobs are not loaded or used as a gate for list metadata.');
  assert.throws(() => reader.select(encoded, { execution: { shots: [{ qualityReview: true }] } }, { currentDataFormat: 1 }), { code: 'director_current_archive_invalid' });
  assert.throws(() => reader.select(encoded, { productionHistory: [{ id: true }] }, { currentDataFormat: 1 }), { code: 'director_history_archive_invalid' });
  assert.throws(() => reader.hydrate(encoded, { currentDataFormat: 1 }), { code: 'director_current_archive_invalid' });
});

test('selected repeated chunks are verified once per read, copied independently, and reverified on another call', t => {
  const { db } = memory(t), chunk = currentChunk(db, 'owner', { status: 'complete', native: { exact: ' 原文 Ω\r\n' } });
  const project = { id: 'owner', execution: { ownerId: 'owner', exports: [chunk, clone(chunk)] } };
  const { reader, reads } = observedReader(db), selection = { execution: { exports: [true] } };
  const selected = reader.select(project, selection, { currentDataFormat: 1 });
  assert.equal(reads.length, 1); assert.notEqual(selected.execution.exports[0], selected.execution.exports[1]);
  selected.execution.exports[0].native.exact = 'Changed locally';
  assert.equal(selected.execution.exports[1].native.exact, ' 原文 Ω\r\n');
  db.prepare('UPDATE director_current_data SET payload=? WHERE project_id=? AND digest=?')
    .run(JSON.stringify({ status: 'rewritten' }), 'owner', chunk[CURRENT_REF].digest);
  assert.throws(() => reader.select(project, selection, { currentDataFormat: 1 }), { code: 'director_current_archive_invalid' });
  assert.equal(reads.length, 2, 'No previously decoded value is trusted across calls.');
});

test('selected archive ownership, wrapper and format validation remain fail-closed', t => {
  const { db } = memory(t), chunk = currentChunk(db, 'owner', { ownerId: 'owner', status: 'running' });
  const { reader, reads } = observedReader(db), selection = { execution: { ownerId: true, status: true } };
  for (const change of [
    value => value[CURRENT_REF].projectId = 'foreign', value => value[CURRENT_REF].version = 2,
    value => value[CURRENT_REF].digest = '0'.repeat(64), value => value.extra = 'Untrusted',
    value => value[CURRENT_REF].extra = 'Untrusted'
  ]) {
    const invalid = clone(chunk); change(invalid);
    assert.throws(() => reader.select({ id: 'owner', execution: invalid }, selection, { currentDataFormat: 1 }), { code: 'director_current_archive_invalid' });
  }
  assert.throws(() => reader.select({ id: 'foreign', execution: chunk }, selection, { currentDataFormat: 1 }), { code: 'director_current_archive_invalid' });
  for (const currentDataFormat of [2, -1, '1', null])
    assert.throws(() => reader.select({ id: 'owner', execution: chunk }, selection, { currentDataFormat }), { code: 'director_current_archive_invalid' });
  assert.throws(() => reader.select({ execution: chunk }, selection, { currentDataFormat: 1 }), { code: 'director_history_archive_invalid' });
  assert.equal(reads.length, 1, 'Only the valid-shaped missing digest warrants a payload query.');
});

test('select preserves legacy and escaped literal current markers and only hydrates history when requested', t => {
  const { db, save } = memory(t), literal = { [CURRENT_REF]: { version: 1, projectId: 'foreign', digest: '0'.repeat(64) }, extra: 'Human JSON' };
  const original = { id: 'owner', ai: { input: literal, status: 'complete' }, productionHistory: [receipt(), receipt()] };
  const { reader, reads } = observedReader(db);
  assert.deepEqual(reader.select(original, { ai: { input: true } }), { ai: { input: literal } });
  assert.equal(reads.length, 0);
  const encoded = save(original), selected = reader.select(encoded, { ai: { input: { [CURRENT_REF]: true, extra: true } } }, { currentDataFormat: 1 });
  assert.deepEqual(selected, { ai: { input: literal } });
  assert.equal(reads.length, 1, 'An escaped literal is decoded once and never interpreted again.');
  assert.deepEqual(reader.select(encoded, { productionHistory: [{ id: true, status: true }] }, { currentDataFormat: 1 }),
    { productionHistory: [{ id: 'old-production', status: 'canceled' }, { id: 'old-production', status: 'canceled' }] });
  assert.equal(reads.length, 2, 'Identical selected history records share one fetch during their read.');
  const restored = reader.select(encoded, { productionHistory: true }, { currentDataFormat: 1 });
  assert.deepEqual(restored, { productionHistory: original.productionHistory });
  restored.productionHistory[0].tasks[0].id = 'Locally changed';
  assert.equal(restored.productionHistory[1].tasks[0].id, 'opening');
});

test('legacy inline records and absent histories remain readable without changing source or diagnostics', t => {
  const { archive } = memory(t), original = { id: 'owner', source: ' 완전 원문\n🙂 ', productionHistory: [receipt()] }, before = clone(original);
  assert.deepEqual(archive.hydrate(clone(original)), original);
  assert.deepEqual(archive.hydrate({ id: 'owner', source: original.source }), { id: 'owner', source: original.source });
  const prepared = archive.prepare(original);
  assert.deepEqual(original, before);
  assert.equal(prepared.receipts[0].payload, JSON.stringify(receipt()));
  assert.equal(prepared.receipts[0].digest, createHash('sha256').update(JSON.stringify(receipt())).digest('hex'));
});

test('exact one-hop history roundtrip deduplicates identical content within its owner and remains reversible', t => {
  const { archive, db, save } = memory(t), original = { id: 'owner', productionHistory: [receipt(), receipt()], source: 'Untouched source.' };
  const encoded = save(original);
  assert.deepEqual(Object.keys(encoded.productionHistory[0]), [REF]);
  assert.deepEqual(encoded.productionHistory[0], encoded.productionHistory[1]);
  assert.equal(db.prepare('SELECT count(*) AS n FROM director_production_history').get().n, 1);
  assert.deepEqual(archive.hydrate(encoded), original);
  assert.equal(JSON.stringify(archive.hydrate(encoded)), JSON.stringify(original));
  save(original);
  assert.equal(db.prepare('SELECT count(*) AS n FROM director_production_history').get().n, 1);
  const foreign = { ...clone(original), id: 'other-owner' }; save(foreign);
  assert.equal(db.prepare('SELECT count(*) AS n FROM director_production_history').get().n, 2);
  assert.deepEqual(archive.hydrate(JSON.parse(db.prepare('SELECT payload FROM director_projects WHERE id=?').get('other-owner').payload)), foreign);
});

test('missing, foreign, malformed and tampered history references fail closed rather than returning shortened history', t => {
  for (const mutate of [
    p => p.productionHistory[0][REF].digest = 'a'.repeat(64),
    p => p.productionHistory[0][REF].projectId = 'foreign-owner',
    p => p.productionHistory[0][REF].version = 2,
    p => p.productionHistory[0][REF].extra = 'untrusted',
    p => p.productionHistory[0].extra = 'untrusted',
  ]) {
    const { archive, save } = memory(t), encoded = save({ id: 'owner', productionHistory: [receipt()] }); mutate(encoded);
    assert.throws(() => archive.hydrate(encoded), { code: 'director_history_archive_invalid' });
  }
  const { archive, save, db } = memory(t), encoded = save({ id: 'owner', productionHistory: [receipt()] });
  db.prepare('UPDATE director_production_history SET payload=?').run(JSON.stringify({ id: 'rewritten', status: 'complete' }));
  assert.throws(() => archive.hydrate(encoded), { code: 'director_history_archive_invalid' });
  assert.throws(() => save({ id: 'owner', productionHistory: [encoded.productionHistory[0]] }), { code: 'director_history_archive_invalid' }, 'Archive references cannot chain or become an unvalidated production receipt.');
});

test('a failed project commit rolls back newly archived records and the project row together', t => {
  const { archive, save, db } = memory(t), original = { id: 'owner', productionHistory: [receipt()] }; save(original);
  const before = db.prepare('SELECT payload FROM director_projects WHERE id=?').get('owner').payload;
  const next = clone(original); next.productionHistory.push({ ...receipt(), id: 'new-history', error: 'Distinct retained failure.' });
  assert.throws(() => archive.commit(archive.prepare(next), payload => {
    db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(payload, 'owner');
    throw new Error('Simulated atomic write failure.');
  }), /Simulated atomic write failure/);
  assert.equal(db.prepare('SELECT payload FROM director_projects WHERE id=?').get('owner').payload, before);
  assert.equal(db.prepare('SELECT count(*) AS n FROM director_production_history').get().n, 1);
  assert.deepEqual(archive.hydrate(JSON.parse(before)), original);
});

async function serviceFixture(t, decorate, execution) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'director-history-test-'));
  const runtime = { calls: 0, async generate() { this.calls++; throw Error('History persistence must never start inference.'); } };
  let service;
  const open = () => createDirectorService({ dataDir, runtime, modelState: async () => ({ ready: true, models: [] }), execution, pollMs: 60000 });
  t.after(async () => { await service?.close(); assert.ok(path.resolve(dataDir).startsWith(path.resolve(os.tmpdir()) + path.sep)); await rm(dataDir, { recursive: true, force: true }); });
  service = await open(); const initial = await service.create({ name: 'Untouched saved source', environmentId: 'env-test', script: ' 원문\n🙂 ' }); await service.close();
  const project = decorate(clone(initial)), filename = path.join(dataDir, 'director', 'director.sqlite3');
  const db = new DatabaseSync(filename); db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(project), project.id); db.close();
  service = await open();
  return { runtime, project, filename, get service() { return service; }, async restart() { await service.close(); service = await open(); } };
}

test('public read, list, save and reopen return the exact legacy canceled history while storage archives it', async t => {
  const f = await serviceFixture(t, p => ({ ...p, productionHistory: [receipt(), receipt()] }));
  assert.deepEqual((await f.service.read(f.project.id)).productionHistory, f.project.productionHistory);
  assert.deepEqual(f.service.list().items[0].productionHistory, f.project.productionHistory);
  const saved = await f.service.save(f.project.id, { revision: f.project.revision, name: 'New name only' });
  assert.equal(saved.script, f.project.script); assert.deepEqual(saved.productionHistory, f.project.productionHistory);
  const db = new DatabaseSync(f.filename, { readOnly: true });
  const encoded = JSON.parse(db.prepare('SELECT payload FROM director_projects WHERE id=?').get(f.project.id).payload);
  assert.ok(encoded.productionHistory.every(item => item[REF]?.projectId === f.project.id));
  assert.equal(db.prepare('SELECT count(*) AS n FROM director_production_history').get().n, 1); db.close();
  await f.restart(); assert.deepEqual(await f.service.read(f.project.id), saved); assert.deepEqual(f.service.list().items, [saved]);
  assert.equal(f.runtime.calls, 0);
});

test('the unchanged core 16MiB guard rejects oversized inline data before any current/history archive or project commit', async t => {
  const f = await serviceFixture(t, p => ({ ...p, productionHistory: [receipt()],
    ai: { status: 'complete', rawDiagnostic: 'Native retained data. '.repeat(2000) }, activeDiagnostic: 'X'.repeat(16 * 1024 * 1024) }));
  await assert.rejects(f.service.save(f.project.id, { revision: f.project.revision, name: 'No committed rename' }), error => error.statusCode === 413 && /too large to save/.test(error.message));
  const db = new DatabaseSync(f.filename, { readOnly: true });
  assert.deepEqual(JSON.parse(db.prepare('SELECT payload FROM director_projects WHERE id=?').get(f.project.id).payload), f.project);
  assert.equal(db.prepare('SELECT count(*) AS n FROM director_production_history').get().n, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM director_current_data').get().n, 0); db.close();
  assert.equal(f.runtime.calls, 0);
});

test('ordinary owner refresh can persist already completed first-video QA above the former combined limit without another job', async t => {
  let nativeJobs = 0, snapshots = 0;
  const quality = { status: 'passed', passed: true, sourceHashes: { takeRevision: 'a'.repeat(64) }, rawOriginal: 'Observed frame '.repeat(45000) };
  const execution = { async snapshot(p) { snapshots++; return { ...p.execution, status: 'complete',
    shots: [{ id: 'first-shot', status: 'complete', takes: [{ promptId: 'existing-first-job', qualityReview: clone(quality) }] }],
    videoProject: { id: 'existing-owner-video', scenes: [{ id: 'first-shot', candidates: [{ promptId: 'existing-first-job', qualityReview: clone(quality) }] }] } }; },
    async generate() { nativeJobs++; throw Error('The existing clip needs no regeneration.'); } };
  const f = await serviceFixture(t, p => ({ ...p,
    productionHistory: [{ ...receipt(), fullRawArchive: 'H'.repeat(15 * 1024 * 1024) }],
    production: { status: 'failed', error: 'This Director project is too large to save.' },
    execution: { ownerId: p.id, environmentId: p.environmentId, videoProjectId: 'existing-owner-video', status: 'running', shots: [] } }), execution);
  const beforeSource = f.project.script, completed = await f.service.read(f.project.id);
  assert.equal(completed.execution.status, 'complete'); assert.deepEqual(completed.execution.shots[0].takes[0].qualityReview, quality);
  assert.deepEqual(completed.execution.videoProject.scenes[0].candidates[0].qualityReview, quality);
  assert.deepEqual(completed.productionHistory, f.project.productionHistory);
  assert.equal(completed.script, beforeSource); assert.deepEqual(completed.production, f.project.production, 'Storage recovery does not manufacture a production pass.');
  assert.ok(Buffer.byteLength(JSON.stringify(completed)) > 16 * 1024 * 1024);
  const db = new DatabaseSync(f.filename, { readOnly: true });
  const row = db.prepare('SELECT payload FROM director_projects WHERE id=?').get(f.project.id);
  assert.ok(Buffer.byteLength(row.payload) < 16 * 1024 * 1024); db.close();
  assert.equal(nativeJobs, 0); assert.equal(f.runtime.calls, 0); assert.equal(snapshots, 1);
});

test('large current native receipts share opaque one-hop storage and hydrate byte-exact with independent object identity', t => {
  const { archive, db, save } = memory(t), native = { passed: false, inputFingerprint: 'a'.repeat(64),
    rawOutput: { scene: 'S'.repeat(48000), relationships: 'R'.repeat(48000) }, unknown: { literal: ' 原文 Ω\n🙂 ' } };
  const values = () => Array.from({ length: 70 }, () => ({ inspection: clone(native) }));
  const original = { id: 'owner', script: 'Authored source stays inline.', plan: { unknown: 'Exact plan.' },
    materials: { artifacts: values() }, production: { tasks: values() }, execution: { ownerId: 'owner', shots: values() },
    ai: { status: 'complete', originalInput: { unknownHuman: { $directorCurrentData: { version: 1, projectId: 'foreign', digest: '0'.repeat(64) } } } },
    productionHistory: [receipt()] }, before = JSON.stringify(original);
  assert.ok(Buffer.byteLength(before) > 16 * 1024 * 1024);
  const prepared = archive.prepare(original), encoded = save(original);
  assert.equal(prepared.currentDataFormat, 1); assert.ok(Buffer.byteLength(prepared.payload) < 1024 * 1024);
  assert.equal(db.prepare('SELECT count(*) AS n FROM director_current_data').get().n, 2, 'One repeated whole receipt and one literal-marker escape, no duplicated evidence.');
  const restored = archive.hydrate(encoded, { currentDataFormat: 1 });
  assert.equal(JSON.stringify(restored), before); assert.equal(JSON.stringify(original), before);
  assert.notEqual(restored.materials.artifacts[0].inspection, restored.production.tasks[0].inspection);
  restored.materials.artifacts[0].inspection.rawOutput.scene = 'Local mutation only.';
  assert.equal(restored.production.tasks[0].inspection.rawOutput.scene, native.rawOutput.scene);
  save(original); assert.equal(db.prepare('SELECT count(*) AS n FROM director_current_data').get().n, 2);
  const partial = archive.hydrate(encoded, { currentDataFormat: 1, includeHistory: false });
  assert.deepEqual(partial.execution, original.execution); assert.deepEqual(partial.ai, original.ai);
  assert.ok(partial.productionHistory[0][REF]);
  const foreign = { ...clone(original), id: 'another-owner' }; save(foreign);
  assert.equal(db.prepare('SELECT count(*) AS n FROM director_current_data').get().n, 4, 'No owner borrows another project’s stored payload.');
});

test('current archive owner, wrapper, format, missing and tampered payloads fail closed without changing a native negative', t => {
  const { archive, db, save } = memory(t), original = { id: 'owner', production: { native: { passed: false, raw: 'Q'.repeat(70000) } } }, encoded = save(original);
  for (const mutate of [p => p.production.native.raw.$directorCurrentData.projectId = 'foreign',
    p => p.production.native.raw.$directorCurrentData.digest = '0'.repeat(64), p => p.production.native.raw.extra = true,
    p => p.production.native.raw.$directorCurrentData.version = 2]) {
    const invalid = clone(encoded); mutate(invalid);
    assert.throws(() => archive.hydrate(invalid, { currentDataFormat: 1 }), { code: 'director_current_archive_invalid' });
  }
  for (const currentDataFormat of [2, -1, '1', null])
    assert.throws(() => archive.hydrate(encoded, { currentDataFormat }), { code: 'director_current_archive_invalid' });
  const hash = encoded.production.native.raw.$directorCurrentData.digest;
  const payload = db.prepare('SELECT payload FROM director_current_data WHERE project_id=? AND digest=?').get('owner', hash).payload;
  db.prepare('UPDATE director_current_data SET payload=? WHERE project_id=? AND digest=?').run(JSON.stringify('Rewritten approval'), 'owner', hash);
  assert.throws(() => archive.hydrate(encoded, { currentDataFormat: 1 }), { code: 'director_current_archive_invalid' });
  db.prepare('UPDATE director_current_data SET payload=? WHERE project_id=? AND digest=?').run(payload, 'owner', hash);
  db.prepare('DELETE FROM director_current_data WHERE project_id=? AND digest=?').run('owner', hash);
  assert.throws(() => archive.hydrate(encoded, { currentDataFormat: 1 }), { code: 'director_current_archive_invalid' });
  assert.equal(original.production.native.passed, false);
});

test('current chunks, history, project row and format roll back together after a failed write', t => {
  const { archive, db, save } = memory(t), original = { id: 'owner', productionHistory: [receipt()], production: { status: 'failed' } }; save(original);
  const before = db.prepare('SELECT * FROM director_projects WHERE id=?').get('owner'), next = clone(original);
  next.production.raw = 'N'.repeat(100000); next.productionHistory.push({ id: 'new-negative', status: 'failed' });
  assert.throws(() => archive.commit(archive.prepare(next), payload => {
    db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(payload, 'owner'); throw Error('Atomic fixture failure');
  }), /Atomic fixture failure/);
  assert.deepEqual(db.prepare('SELECT * FROM director_projects WHERE id=?').get('owner'), before);
  assert.equal(db.prepare('SELECT count(*) AS n FROM director_current_data').get().n, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM director_production_history').get().n, 1);
});

test('readonly legacy reader creates no schema and preserves literal reserved keys; encoded literal values remain opaque', t => {
  let operations = 0;
  const reader = createDirectorProductionHistoryArchiveReader({ exec() { operations++; throw Error('DDL is forbidden'); }, prepare() { operations++; throw Error('No archive query needed'); } });
  const original = { id: 'legacy', ai: { raw: { $directorCurrentData: { version: 1, projectId: 'legacy', digest: 'a'.repeat(64) }, extra: 'Literal human JSON' } }, productionHistory: [receipt()] };
  assert.equal(JSON.stringify(reader.hydrate(original)), JSON.stringify(original)); assert.equal(operations, 0);
  assert.throws(() => reader.hydrate({ id: 'legacy', production: { $directorCurrentData: { version: 1, projectId: 'legacy', digest: 'a'.repeat(64) } } }, { currentDataFormat: 1 }), { code: 'director_current_archive_invalid' });
  const { archive, save } = memory(t), encoded = save(original);
  assert.equal(JSON.stringify(archive.hydrate(encoded, { currentDataFormat: 1 })), JSON.stringify(original));
});

test('normal read recovers existing complete QA above 16MiB active state with exact verdicts and no generation, then reopens', async t => {
  let generated = 0, snapshots = 0;
  const quality = { status: 'passed', passed: true, sourceHashes: { takeRevision: 'f'.repeat(64) },
    rawOriginal: 'Actual complete pixels. '.repeat(260000) };
  const execution = { async snapshot(p) { snapshots++; return { ...p.execution, status: 'complete',
    shots: [{ id: 'first-shot', selectedTakeId: 'existing-first-job', takes: [{ promptId: 'existing-first-job', qualityReview: clone(quality) }] }],
    videoProject: { id: 'existing-owner-video', scenes: [{ id: 'first-shot', candidates: [{ promptId: 'existing-first-job', qualityReview: clone(quality) }] }] } }; },
    async generate() { generated++; throw Error('Never regenerate this already completed media.'); } };
  const f = await serviceFixture(t, p => ({ ...p, materials: { artifacts: [], rawObservations: 'M'.repeat(4 * 1024 * 1024) },
    production: { status: 'failed', error: 'This Director project is too large to save.', rawObservation: 'P'.repeat(2 * 1024 * 1024) },
    ai: { status: 'complete', rawNativePlan: 'A'.repeat(1024 * 1024) }, productionHistory: [receipt()],
    execution: { ownerId: p.id, environmentId: p.environmentId, videoProjectId: 'existing-owner-video', status: 'running', shots: [] } }), execution);
  const saved = await f.service.read(f.project.id);
  assert.ok(Buffer.byteLength(JSON.stringify(saved)) > 16 * 1024 * 1024);
  assert.deepEqual(saved.execution.shots[0].takes[0].qualityReview, quality); assert.deepEqual(saved.production, f.project.production);
  assert.equal(saved.script, f.project.script); assert.deepEqual(saved.materials.rawObservations, f.project.materials.rawObservations);
  assert.deepEqual(f.service.list().items[0], saved);
  const db = new DatabaseSync(f.filename, { readOnly: true }), row = db.prepare('SELECT * FROM director_projects WHERE id=?').get(f.project.id);
  assert.ok(Buffer.byteLength(row.payload) < 16 * 1024 * 1024); assert.equal(row.current_data_format, 1);
  assert.deepEqual(createDirectorProductionHistoryArchiveReader(db).hydrate(JSON.parse(row.payload), { currentDataFormat: row.current_data_format }), saved); db.close();
  await f.restart(); const reread = await f.service.read(f.project.id); assert.deepEqual(reread.execution, saved.execution);
  assert.deepEqual(reread.productionHistory, saved.productionHistory); assert.equal(generated, 0); assert.equal(f.runtime.calls, 0); assert.equal(snapshots, 2);
});
