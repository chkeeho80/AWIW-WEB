import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import { createDirectorService } from '../backend/director.mjs';
import { createDirectorProductionHistoryArchive } from '../backend/director-history-store.mjs';

const clone = value => structuredClone(value);
const aiRecord = (project, status = 'complete') => ({
  id: 'director_ai_' + project.id, status, phase: 'reviewing-plan', operation: 'plan',
  createdAt: project.createdAt, updatedAt: project.updatedAt,
  finishedAt: status === 'running' ? '' : project.updatedAt,
  completedStages: 7, totalStages: 11, error: '', errorCode: '', cancelRequested: false,
  executionEnvironmentId: 'selected-execution', modelId: 'selected-local-writer',
});
const expectedActivity = project => ({
  id: project.ai.id, projectId: project.id, kind: 'director-ai', status: project.ai.status,
  phase: project.ai.phase, title: project.name, operation: project.ai.operation,
  createdAt: project.ai.createdAt, updatedAt: project.ai.updatedAt,
  finishedAt: project.ai.finishedAt, completedStages: 7, totalStages: 11,
  error: '', errorCode: '', cancelRequested: false,
  input: { environmentId: 'selected-execution', projectEnvironmentId: project.environmentId,
    modelId: 'selected-local-writer' },
});

async function fixture(t) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'director-activity-history-test-'));
  const reads = { archivePayloads: 0, archiveBytes: 0 };
  const prepare = DatabaseSync.prototype.prepare;
  t.mock.method(DatabaseSync.prototype, 'prepare', function (sql, ...args) {
    const statement = prepare.call(this, sql, ...args);
    if (/^SELECT payload FROM director_production_history\b/u.test(sql)) {
      const get = statement.get.bind(statement);
      t.mock.method(statement, 'get', (...values) => {
        reads.archivePayloads++;
        const row = get(...values);
        reads.archiveBytes += Buffer.byteLength(row?.payload || '');
        return row;
      });
    }
    return statement;
  });
  const runtime = { calls: 0, async generate() { this.calls++; throw Error('Activity must not start inference.'); } };
  const service = await createDirectorService({ dataDir, runtime, modelState: async () => ({ ready: false, models: [] }), pollMs: 60000 });
  const db = new DatabaseSync(path.join(dataDir, 'director', 'director.sqlite3'));
  const archive = createDirectorProductionHistoryArchive(db);
  t.after(async () => {
    await service.close(); db.close();
    const target = path.resolve(dataDir), intendedRoot = path.resolve(os.tmpdir());
    assert.ok(target.startsWith(intendedRoot + path.sep));
    await rm(target, { recursive: true, force: true });
  });
  const writeRaw = project => db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(project), project.id);
  const store = project => {
    const prepared = archive.prepare(project);
    archive.commit(prepared, payload => db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(payload, project.id));
    return JSON.parse(prepared.payload);
  };
  const reset = () => { reads.archivePayloads = 0; reads.archiveBytes = 0; };
  return { service, db, runtime, reads, reset, store, writeRaw };
}

test('activity polls read zero archived payloads and retain exact current AI metadata; full list and read still hydrate', async t => {
  const f = await fixture(t), project = await f.service.create({ name: 'Current Director work', environmentId: 'project-environment', modelId: 'project-local-model' });
  project.ai = aiRecord(project, 'running');
  project.productionHistory = [{ id: 'past-production', status: 'failed', error: 'A retained negative verdict.',
    tasks: [{ id: 'past-opening', qualityReview: { passed: false, rawOutput: { evidence: 'Exact old pixels.',
      source: ' 원문\n🙂 ', completeDiagnostic: 'Full retained diagnostic. '.repeat(50000) } } }] }];
  const encoded = f.store(project);
  assert.ok(encoded.productionHistory[0].$directorProductionHistory);
  f.reset();
  for (let poll = 0; poll < 5; poll++) assert.deepEqual(f.service.activityJobs(), [expectedActivity(project)]);
  assert.deepEqual(f.reads, { archivePayloads: 0, archiveBytes: 0 });
  const listed = f.service.list().items[0];
  assert.deepEqual(listed.productionHistory, project.productionHistory);
  assert.equal(f.reads.archivePayloads, 1); assert.ok(f.reads.archiveBytes > 1024 * 1024);
  const read = await f.service.read(project.id);
  assert.deepEqual(read.productionHistory, project.productionHistory);
  assert.equal(f.reads.archivePayloads, 2);
  assert.deepEqual(f.service.activityJobs(), [expectedActivity(read)]);
  assert.equal(f.reads.archivePayloads, 2); assert.equal(f.runtime.calls, 0);
});

test('activity preserves every AI status and existing owner, deleted, absent-AI filtering without archived reads', async t => {
  const f = await fixture(t), kept = [];
  for (const status of ['queued', 'running', 'complete', 'failed', 'interrupted', 'canceled']) {
    const project = await f.service.create({ name: status, environmentId: 'project-environment' });
    project.ai = aiRecord(project, status);
    project.productionHistory = [{ id: 'past-' + status, status: 'canceled' }];
    f.store(project); kept.push(project);
  }
  const absent = await f.service.create({ name: 'No AI' }); f.store({ ...absent, productionHistory: [{ id: 'absent-past' }] });
  const deleted = await f.service.create({ name: 'Deleted' });
  deleted.ai = aiRecord(deleted); deleted.deletedAt = deleted.updatedAt;
  deleted.productionHistory = [{ id: 'deleted-past' }]; f.store(deleted);
  const foreign = await f.service.create({ name: 'Foreign execution' });
  foreign.ai = aiRecord(foreign); foreign.execution = { ownerId: 'different-owner', status: 'complete' };
  foreign.productionHistory = [{ id: 'foreign-past' }]; f.store(foreign);
  f.reset();
  const actual = f.service.activityJobs();
  assert.deepEqual(actual.map(item => item.projectId).sort(), kept.map(item => item.id).sort());
  for (const project of kept) assert.deepEqual(actual.find(item => item.projectId === project.id), expectedActivity(project));
  assert.deepEqual(f.reads, { archivePayloads: 0, archiveBytes: 0 });
  await assert.rejects(f.service.read(foreign.id), { statusCode: 403 });
  await assert.rejects(f.service.read(deleted.id), { code: 'director_project_deleted' });
  assert.deepEqual(f.service.list({ includeDeleted: true }).items.find(item => item.id === deleted.id).productionHistory, deleted.productionHistory);
  assert.equal(f.runtime.calls, 0);
});

test('activity retains saved work defaults and rejects invalid save kind and timestamps', async t => {
  const f = await fixture(t), project = await f.service.create({ name: 'Saved metadata' });
  project.ai = aiRecord(project);
  const original = { ...project, productionHistory: [{ id: 'past-metadata' }] };
  const encoded = f.store(original);
  delete encoded.saveKind; delete encoded.savedAt; delete encoded.deletedAt;
  f.writeRaw(encoded); f.reset();
  assert.deepEqual(f.service.activityJobs(), [expectedActivity(project)]);
  assert.equal(f.reads.archivePayloads, 0);
  const restored = await f.service.read(project.id);
  assert.equal(restored.saveKind, 'auto'); assert.equal(restored.savedAt, project.updatedAt); assert.equal(restored.deletedAt, null);
  for (const patch of [{ saveKind: 'forged' }, { savedAt: 'invalid-time' }, { deletedAt: 'invalid-time' }]) {
    f.writeRaw({ ...encoded, ...patch }); f.reset();
    assert.throws(() => f.service.activityJobs(), /saved work metadata is invalid|automatic or manual saved work/u);
    assert.equal(f.reads.archivePayloads, 0);
    await assert.rejects(f.service.read(project.id), /saved work metadata is invalid|automatic or manual saved work/u);
  }
  assert.equal(f.runtime.calls, 0);
});

test('metadata-only activity does not turn missing or tampered production archives into readable projects', async t => {
  const f = await fixture(t), project = await f.service.create({ name: 'Archive remains authoritative' });
  project.ai = aiRecord(project); project.productionHistory = [{ id: 'immutable-past', status: 'failed', rawOutput: { verdict: 'failed' } }];
  const encoded = f.store(project), reference = encoded.productionHistory[0].$directorProductionHistory;
  const archivePayload = f.db.prepare('SELECT payload FROM director_production_history WHERE project_id=? AND digest=?').get(project.id, reference.digest).payload;
  for (const damage of ['tampered', 'missing']) {
    if (damage === 'tampered') f.db.prepare('UPDATE director_production_history SET payload=? WHERE project_id=? AND digest=?')
      .run(JSON.stringify({ id: 'changed-past', status: 'complete' }), project.id, reference.digest);
    else f.db.prepare('DELETE FROM director_production_history WHERE project_id=? AND digest=?').run(project.id, reference.digest);
    f.reset();
    assert.deepEqual(f.service.activityJobs(), [expectedActivity(project)]);
    assert.equal(f.reads.archivePayloads, 0);
    assert.throws(() => f.service.list(), { code: 'director_history_archive_invalid' });
    await assert.rejects(f.service.read(project.id), { code: 'director_history_archive_invalid' });
    await assert.rejects(f.service.save(project.id, { revision: project.revision, name: 'No bypassed save' }), { code: 'director_history_archive_invalid' });
    assert.equal(f.db.prepare('SELECT payload FROM director_projects WHERE id=?').get(project.id).payload, JSON.stringify(encoded));
    if (damage === 'missing') f.db.prepare('INSERT INTO director_production_history(project_id,digest,payload) VALUES(?,?,?)').run(project.id, reference.digest, archivePayload);
  }
  assert.deepEqual((await f.service.read(project.id)).productionHistory, project.productionHistory);
  assert.equal(f.runtime.calls, 0);
});
