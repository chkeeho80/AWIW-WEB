import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createDirectorService } from '../backend/director.mjs';
import { createDirectorProductionHistoryArchive } from '../backend/director-history-store.mjs';

async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'director-project-query-'));
  const reads = { current: 0, history: 0, snapshots: 0 };
  const prepare = DatabaseSync.prototype.prepare;
  t.mock.method(DatabaseSync.prototype, 'prepare', function (sql, ...args) {
    const statement = prepare.call(this, sql, ...args);
    const key = /^SELECT payload FROM director_current_data\b/u.test(sql) ? 'current'
      : /^SELECT payload FROM director_production_history\b/u.test(sql) ? 'history' : '';
    if (key) { const get = statement.get.bind(statement); t.mock.method(statement, 'get', (...values) => { reads[key]++; return get(...values); }); }
    return statement;
  });
  const runtime = { generate() { throw Error('Metadata queries must not run AI.'); }, status: () => ({ ready: false, models: [] }) };
  let service = await createDirectorService({ dataDir, runtime, pollMs: 60000,
    execution: { snapshot(project) { reads.snapshots++; return project.execution; } } });
  const db = new DatabaseSync(join(dataDir, 'director', 'director.sqlite3'));
  const archive = createDirectorProductionHistoryArchive(db);
  t.after(async () => { await service.close(); db.close(); const path = relative(tmpdir(), dataDir); assert.ok(path && !path.startsWith('..') && !isAbsolute(path)); await rm(dataDir, { recursive: true, force: true }); });
  const store = project => {
    const prepared = archive.prepare(project);
    archive.commit(prepared, payload => db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(payload, project.id));
    return JSON.parse(prepared.payload);
  };
  const reset = () => { reads.current = 0; reads.history = 0; reads.snapshots = 0; };
  return { get service() { return service; }, db, reads, store, reset,
    async restart() { await service.close(); service = await createDirectorService({ dataDir, runtime, pollMs: 60000,
      execution: { snapshot(project) { reads.snapshots++; return project.execution; } } }); } };
}

test('saved-work and idle-state queries skip large receipts, keep lifecycle, and never observe the video engine', async t => {
  const f = await fixture(t), project = await f.service.create({ name: '원문 이름 Ω', script: '원문 🌌\n' });
  project.ai = { id: 'ai', status: 'failed', request: { raw: 'Native writer input. '.repeat(3000) } };
  project.execution = { ownerId: project.id, status: 'complete', run: { status: 'complete' }, exports: [{ status: 'complete' }],
    shots: [{ takes: [{ qualityReview: { status: 'rejected', passed: false, request: { raw: 'Actual pixels. '.repeat(3000) } } }] }] };
  project.productionHistory = [{ id: 'old', rawOutput: 'Historical diagnosis. '.repeat(30000) }];
  f.store(project); f.reset();
  const before = f.db.prepare('SELECT payload FROM director_projects WHERE id=?').get(project.id).payload;
  const listed = (await f.service.handle({ method: 'GET', path: '/api/director/projects' })).data.items[0];
  assert.equal(listed.name, project.name); assert.equal(listed.revision, project.revision);
  assert.equal(listed.execution.ownerId, project.id); assert.equal(listed.execution.exports[0].status, 'complete');
  assert.equal(listed.script, undefined); assert.equal(listed.productionHistory, undefined); assert.equal(listed.execution.shots, undefined);
  for (let poll = 0; poll < 4; poll++) {
    const state = (await f.service.handle({ method: 'GET', path: `/api/director/projects/${project.id}/state` })).data;
    assert.deepEqual(state, { id: project.id, revision: project.revision, updatedAt: project.updatedAt,
      aiStatus: 'failed', productionStatus: '', executionStatus: 'complete', active: false });
    assert.ok(Buffer.byteLength(JSON.stringify(state)) < 512);
  }
  assert.deepEqual(f.reads, { current: 0, history: 0, snapshots: 0 });
  assert.equal(f.db.prepare('SELECT payload FROM director_projects WHERE id=?').get(project.id).payload, before);
  await f.restart(); assert.deepEqual(f.reads, { current: 0, history: 0, snapshots: 0 }, 'idle startup also skips all archived diagnostics');
  const complete = await f.service.read(project.id);
  assert.deepEqual(complete.productionHistory, project.productionHistory); assert.deepEqual(complete.execution.shots, project.execution.shots);
  assert.ok(f.reads.current > 0 && f.reads.history > 0);
});

test('state queries observe revisions and every running operation without trusting a cached approval', async t => {
  const f = await fixture(t), project = await f.service.create({ name: 'Project' });
  for (const operation of [ { ai: { status: 'running' } }, { production: { status: 'queued' } },
    { execution: { ownerId: project.id, status: 'complete', run: { status: 'stopping' } } },
    { execution: { ownerId: project.id, status: 'complete', exports: [{ status: 'exporting' }] } } ]) {
    f.store({ ...project, ...operation }); assert.equal(f.service.readState(project.id).active, true);
  }
  f.store({ ...project, name: 'Changed elsewhere', revision: project.revision + 1, updatedAt: new Date().toISOString() });
  assert.equal(f.service.readState(project.id).revision, project.revision + 1); assert.equal(f.service.readState(project.id).active, false);
});

test('metadata queries preserve project ownership and deleted-work access rules', async t => {
  const f = await fixture(t), project = await f.service.create({ name: 'Project' });
  f.store({ ...project, execution: { ownerId: 'foreign', status: 'complete' } });
  assert.throws(() => f.service.readState(project.id), { statusCode: 403 });
  assert.deepEqual((await f.service.handle({ method: 'GET', path: '/api/director/projects' })).data.items, []);
  f.store({ ...project, deletedAt: project.updatedAt });
  assert.throws(() => f.service.readState(project.id), { code: 'director_project_deleted' });
  assert.deepEqual((await f.service.handle({ method: 'GET', path: '/api/director/projects' })).data.items, []);
  assert.equal((await f.service.handle({ method: 'GET', path: '/api/director/projects', query: { includeDeleted: 'true' } })).data.items[0].deletedAt, project.updatedAt);
  assert.throws(() => f.service.readState('missing-project'), { statusCode: 404 });
});

test('browsing does not promote damaged diagnostic archives into editable or executable projects', async t => {
  const f = await fixture(t), project = await f.service.create({ name: 'Project' });
  const encoded = f.store({ ...project, productionHistory: [{ id: 'old', verdict: 'rejected' }] });
  f.db.prepare('DELETE FROM director_production_history WHERE project_id=?').run(project.id);
  assert.equal(f.service.readState(project.id).active, false);
  assert.equal((await f.service.handle({ method: 'GET', path: '/api/director/projects' })).data.items[0].id, project.id);
  await assert.rejects(f.service.read(project.id), { code: 'director_history_archive_invalid' });
  await assert.rejects(f.service.save(project.id, { revision: project.revision, name: 'Must not overwrite history' }), { code: 'director_history_archive_invalid' });
  assert.equal(f.db.prepare('SELECT payload FROM director_projects WHERE id=?').get(project.id).payload, JSON.stringify(encoded));
});
