import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import { createDirectorService } from '../backend/director.mjs';
import { createDirectorProductionHistoryArchive } from '../backend/director-history-store.mjs';

const clone = value => structuredClone(value);
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

async function fixture(t) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'director-refresh-read-test-'));
  const reads = { project: 0, history: 0 }, prepare = DatabaseSync.prototype.prepare;
  let onProjectRead = () => {}, observe = async project => project.execution, snapshots = 0;
  t.mock.method(DatabaseSync.prototype, 'prepare', function (sql, ...args) {
    const statement = prepare.call(this, sql, ...args), get = statement.get.bind(statement);
    if (sql === 'SELECT payload,current_data_format FROM director_projects WHERE id=?')
      t.mock.method(statement, 'get', (...values) => {
        reads.project++;
        onProjectRead(reads.project, values);
        return get(...values);
      });
    else if (/^SELECT payload FROM director_production_history\b/u.test(sql))
      t.mock.method(statement, 'get', (...values) => { reads.history++; return get(...values); });
    return statement;
  });
  const runtime = { async generate() { throw Error('Refresh must not invoke AI.'); } };
  const service = await createDirectorService({ dataDir, runtime,
    modelState: async () => ({ ready: false, models: [] }), pollMs: 60000,
    execution: { async snapshot(project) { snapshots++; return observe(project); } } });
  const db = new DatabaseSync(path.join(dataDir, 'director', 'director.sqlite3'));
  const archive = createDirectorProductionHistoryArchive(db);
  t.after(async () => {
    await service.close(); db.close();
    const target = path.resolve(dataDir);
    assert.ok(target.startsWith(path.resolve(os.tmpdir()) + path.sep));
    await rm(target, { recursive: true, force: true });
  });
  const writeRaw = project => db.prepare('UPDATE director_projects SET payload=? WHERE id=?')
    .run(JSON.stringify(project), project.id);
  const raw = id => prepare.call(db, 'SELECT payload FROM director_projects WHERE id=?').get(id).payload;
  const store = project => {
    const prepared = archive.prepare(project);
    archive.commit(prepared, payload => db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(payload, project.id));
  };
  const project = await service.create({ name: 'Current film', environmentId: 'owned-environment',
    idea: 'Human premise remains complete. 🙂', script: 'Human-authored script\n마지막 문장.',
    style: 'Human style', language: 'English', spokenLanguage: 'Korean',
    plan: { title: 'Manual plan', shots: [{ id: 'shot-one', duration: 10,
      prompt: 'A traveller walks along the path and rests.', connection: 'cut' }] } });
  project.execution = { ownerId: project.id, environmentId: project.environmentId,
    videoProjectId: 'owned-video', status: 'complete', pollError: null,
    shots: [{ id: 'shot-one', takes: [{ promptId: 'take-one', status: 'complete',
      qualityReview: { status: 'failed', passed: false, contextFingerprint: 'exact-context',
        rawOutput: { source: 'Complete source\n원문 🙂', evidence: 'A retained negative judgment.' } } }] }],
    invalidatedResults: { 'old-result': { reason: 'An authored direction changed.' } } };
  project.productionHistory = [{ id: 'past-production', status: 'failed',
    rawOutput: { source: 'Complete old source', evidence: 'Exact retained historical negative.' } }];
  store(project);
  const reset = () => { reads.project = 0; reads.history = 0; };
  reset();
  return { service, project, reads, raw, writeRaw, store, reset,
    get snapshots() { return snapshots; },
    setSnapshot(fn) { observe = fn; }, setReadHook(fn) { onProjectRead = fn; } };
}

test('unchanged refresh reads the full project and archive twice without rewriting or caching source and QA', async t => {
  const f = await fixture(t), before = f.raw(f.project.id);
  for (let index = 0; index < 3; index++) {
    f.reset();
    const actual = await f.service.read(f.project.id);
    assert.deepEqual(actual, f.project);
    assert.deepEqual(f.reads, { project: 2, history: 2 });
    assert.equal(f.raw(f.project.id), before);
    actual.script = 'Caller mutation';
    actual.execution.shots[0].takes[0].qualityReview.rawOutput.evidence = 'Caller mutation';
    actual.productionHistory[0].rawOutput.evidence = 'Caller mutation';
  }
  assert.equal(f.snapshots, 3);
  const edited = { ...f.project, name: 'New stored name', script: 'New complete human script',
    execution: { ...f.project.execution, invalidatedResults: { 'new-result': { reason: 'New invalidation.' } } } };
  f.store(edited); f.reset();
  assert.deepEqual(await f.service.read(edited.id), edited);
  assert.deepEqual(f.reads, { project: 2, history: 2 });
});

test('changed refresh still persists and performs the final full stored read', async t => {
  const f = await fixture(t);
  f.setSnapshot(project => ({ ...project.execution, observedProgress: { completed: 1, total: 6 } }));
  const actual = await f.service.read(f.project.id);
  assert.equal(f.reads.project, 4, 'initial + latest + persist previous + fresh stored remain');
  assert.equal(f.reads.history, 5, 'every full read and archive commit still validates its old receipt');
  assert.equal(actual.revision, f.project.revision + 1);
  assert.deepEqual(actual.execution.observedProgress, { completed: 1, total: 6 });
  assert.deepEqual(actual.productionHistory, f.project.productionHistory);
  assert.deepEqual(actual.execution.shots, f.project.execution.shots);
  assert.deepEqual(actual.execution.invalidatedResults, f.project.execution.invalidatedResults);
  assert.equal(actual.script, f.project.script);
  assert.deepEqual(actual.plan, f.project.plan);
  assert.deepEqual(JSON.parse(f.raw(actual.id)).execution, actual.execution);
});

test('an unchanged pending refresh returns concurrent name and comment saves from its latest full read', async t => {
  const f = await fixture(t), started = deferred(), finish = deferred();
  f.setSnapshot(async project => { started.resolve(); await finish.promise; return project.execution; });
  const reading = f.service.read(f.project.id);
  await started.promise;
  const saved = await f.service.save(f.project.id, { revision: f.project.revision,
    name: 'Name saved during observation', comments: [{ shotId: 'shot-one', text: 'Complete new human comment.' }] });
  const afterSaveReads = f.reads.project;
  finish.resolve();
  assert.deepEqual(await reading, saved);
  assert.equal(f.reads.project - afterSaveReads, 1, 'only the latest stored read follows the await');
});

test('a pending refresh cannot overwrite a changed authored plan or execution receipt', async t => {
  const f = await fixture(t), started = deferred(), finish = deferred();
  f.setSnapshot(async project => { started.resolve(); await finish.promise;
    return { ...project.execution, observedProgress: { completed: 6, total: 6 } }; });
  const reading = f.service.read(f.project.id);
  await started.promise;
  const saved = await f.service.save(f.project.id, { revision: f.project.revision,
    plan: { ...f.project.plan, title: 'New authored plan' } });
  finish.resolve();
  assert.deepEqual(await reading, saved);
  assert.deepEqual(JSON.parse(f.raw(saved.id)).execution, saved.execution);
  assert.equal(saved.execution.observedProgress, undefined);
});

test('a pending refresh still observes deletion and cannot revive the saved work', async t => {
  const f = await fixture(t), started = deferred(), finish = deferred();
  f.setSnapshot(async project => { started.resolve(); await finish.promise;
    return { ...project.execution, observedProgress: { completed: 6, total: 6 } }; });
  const reading = f.service.read(f.project.id);
  await started.promise;
  const deleted = await f.service.delete(f.project.id, { revision: f.project.revision });
  const deletedPayload = f.raw(deleted.id);
  finish.resolve();
  await assert.rejects(reading, { code: 'director_project_deleted' });
  assert.equal(f.raw(deleted.id), deletedPayload);
});

test('latest stored ownership is checked after an unchanged pending refresh', async t => {
  const f = await fixture(t), started = deferred(), finish = deferred();
  f.setSnapshot(async project => { started.resolve(); await finish.promise; return project.execution; });
  const reading = f.service.read(f.project.id);
  await started.promise;
  f.store({ ...f.project, execution: { ...f.project.execution, ownerId: 'another-project' } });
  const foreignPayload = f.raw(f.project.id);
  finish.resolve();
  await assert.rejects(reading, { statusCode: 403 });
  assert.equal(f.raw(f.project.id), foreignPayload);
});

test('changed refresh retains the post-persist fresh ownership validation', async t => {
  const f = await fixture(t);
  f.setSnapshot(project => ({ ...project.execution, observedProgress: { completed: 1, total: 6 } }));
  f.setReadHook(count => {
    if (count !== 4) return;
    const latest = JSON.parse(f.raw(f.project.id));
    latest.execution.ownerId = 'another-project';
    f.writeRaw(latest);
  });
  await assert.rejects(f.service.read(f.project.id), { statusCode: 403 });
  assert.equal(f.reads.project, 4);
  const latest = JSON.parse(f.raw(f.project.id));
  assert.equal(latest.revision, f.project.revision + 1);
  assert.deepEqual(latest.execution.observedProgress, { completed: 1, total: 6 });
});

test('concurrent unchanged reads share one pending observation and later reads remain fresh', async t => {
  const f = await fixture(t), started = deferred(), finish = deferred();
  f.setSnapshot(async project => { started.resolve(); await finish.promise; return project.execution; });
  const first = f.service.read(f.project.id);
  await started.promise;
  const second = f.service.read(f.project.id);
  assert.equal(f.reads.project, 1);
  finish.resolve();
  assert.deepEqual(await Promise.all([first, second]), [f.project, f.project]);
  assert.deepEqual(f.reads, { project: 2, history: 2 });
  assert.equal(f.snapshots, 1);
  f.reset();
  f.setSnapshot(project => project.execution);
  assert.deepEqual(await f.service.read(f.project.id), f.project);
  assert.deepEqual(f.reads, { project: 2, history: 2 });
  assert.equal(f.snapshots, 2);
});
