import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, relative, isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createDirectorService } from '../backend/director.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';

async function fixture(t) {
  const parent = await ensureDevelopmentDirectory(undefined, 'runs', 'director-mcp-stage-b3-2026-10-22', 'environment-tests');
  const directory = await mkdtemp(join(parent, 'data-')), calls = [], registered = new Set(['env_one', 'env_two']);
  const forbidden = () => assert.fail('Environment binding must not run native media or a local AI writer.');
  const options = { dataDir: directory, runtime: { generate: forbidden, status: forbidden },
    getEnvironment(id) { calls.push({ kind: 'environment', id }); if (!registered.has(id)) throw Object.assign(Error('Not registered'), { statusCode: 404 }); return { id }; },
    externalFilm: { media: { compileRender: forbidden, startRender: forbidden, inspectRender: forbidden, cancelRender: forbidden, saveRender: forbidden, readRendered: forbidden,
      async probeSource(environmentId, { source }) { if (!registered.has(environmentId)) throw Object.assign(Error('No registered environment'), { statusCode: 400 });
        calls.push({ kind: 'probe', environmentId, source }); return { sourceRevision: 'a'.repeat(64), width: 64, height: 64, fps: 24, duration: 2, hasAudio: false }; } },
      evidence: { capabilities: () => ({ pixels: 'unverified', temporal: 'unverified', audio: 'unverified' }), prepare: forbidden, read: forbidden } } };
  let service = await createDirectorService(options);
  t.after(async () => { await service.close(); const child = relative(parent, directory); assert.ok(child && !child.startsWith('..') && !isAbsolute(child)); await rm(directory, { recursive: true, force: true }); });
  return { directory, calls, get service() { return service; }, async restart() { await service.close(); service = await createDirectorService(options); },
    async create() { return (await service.mcpAuthoring.create({ requestId: randomUUID(), genre: 'film', inputMode: 'blank', originalRequest: '원문과 기존 계획을 유지한다.', targetSeconds: 8 })).project; } };
}

test('an initially unbound Film can bind a registered environment after authoring and recover the same request before source probing', async t => {
  const f = await fixture(t), created = await f.create(), id = created.id;
  const story = { title: '빛', synopsis: '빛이 들어온다.', bible: '빈 방.', script: '빛이 빈 방을 밝힌다.', endingPrompt: 'The room is bright.', characters: [],
    locations: [{ id: 'room', name: '방', description: '빈 방' }], beats: [{ id: 'light', title: '빛', description: '빛이 들어온다.', cause: '아침', result: '밝아짐', weight: 1, characterIds: [], locationId: 'room' }] };
  await f.service.mcpAuthoring.save(id, { requestId: randomUUID(), expectedRevision: 1, story,
    plan: { shots: [{ id: 'one', prompt: 'Light enters.', duration: 2, connection: 'cut', beatId: 'light', characterIds: [], locationId: 'room', startState: 'Dark room', action: 'Light enters', endState: 'Bright room', dialogue: [], sound: {} }] } });
  await assert.rejects(f.service.mcpFilm.candidateSourceGet(id, 'registered_video'), error => error.code === 'director_settings_incomplete' && error.statusCode === 409);
  assert.equal(f.calls.some(row => row.kind === 'probe'), false);
  const before = f.service.mcpAuthoring.get(id).project, request = { requestId: randomUUID(), expectedRevision: 2, environmentId: 'env_one' };
  f.service.mcpExecution.settingsSave(id, request);
  const after = f.service.mcpAuthoring.get(id).project; assert.equal(after.environmentId, 'env_one'); assert.equal(after.revision, 3);
  for (const field of ['story', 'plan', 'references', 'videoSettings']) assert.deepEqual(after[field], before[field]);
  assert.equal(after.authoring.originalRequest, before.authoring.originalRequest); assert.deepEqual(after.authoring.requirements, before.authoring.requirements);
  assert.equal(f.service.mcpExecution.summary(id).policy.version, 1); assert.equal(f.service.mcpExecution.summary(id).policy.spent, 0);
  assert.equal(f.service.mcpExecution.settingsSave(id, request).reused, true);
  const probe = await f.service.mcpFilm.candidateSourceGet(id, 'registered_video'); assert.equal(probe.environmentId, 'env_one'); assert.equal(probe.sourceRevision, 'a'.repeat(64));
  assert.deepEqual(f.calls.filter(row => row.kind === 'probe'), [{ kind: 'probe', environmentId: 'env_one', source: { kind: 'asset', assetId: 'registered_video' } }]);
  await f.restart(); assert.equal(f.service.mcpExecution.settingsSave(id, request).reused, true);
  assert.deepEqual(f.service.mcpAuthoring.request(request.requestId, { includeInput: true }).authoredInput, request);
  assert.throws(() => f.service.mcpExecution.settingsSave(id, { requestId: randomUUID(), expectedRevision: 3, environmentId: 'env_two' }), error => error.code === 'director_external_environment_changed');
  f.service.mcpExecution.settingsSave(id, { requestId: randomUUID(), expectedRevision: 3, environmentId: 'env_one' });
  assert.equal(f.service.mcpAuthoring.get(id).project.environmentId, 'env_one'); assert.equal(f.service.mcpExecution.summary(id).policy.version, 1);
});

test('initial binding rejects an unregistered environment and prior reference bindings without a partial write or receipt', async t => {
  const f = await fixture(t), created = await f.create(), id = created.id;
  const missing = { requestId: randomUUID(), expectedRevision: 1, environmentId: 'missing' };
  assert.throws(() => f.service.mcpExecution.settingsSave(id, missing), error => error.statusCode === 404 && error.code === 'director_external_environment_not_found');
  assert.equal(f.service.mcpAuthoring.get(id).project.environmentId, ''); assert.equal(f.service.mcpAuthoring.get(id).project.revision, 1);
  assert.throws(() => f.service.mcpAuthoring.request(missing.requestId), error => error.statusCode === 404);
  // Isolated fixture represents an older inconsistent record; it must not be
  // silently rebound merely because its top-level environment is empty.
  const db = new DatabaseSync(join(f.directory, 'director', 'director.sqlite3'));
  try { const row = db.prepare('SELECT payload FROM director_projects WHERE id=?').get(id), value = JSON.parse(row.payload);
    value.authoring.referenceReceipts = [{ sourceId: 'prior_cached_reference', environmentId: 'env_two' }];
    db.prepare('UPDATE director_projects SET payload=? WHERE id=?').run(JSON.stringify(value), id);
  } finally { db.close(); }
  assert.throws(() => f.service.mcpExecution.settingsSave(id, { requestId: randomUUID(), expectedRevision: 1, environmentId: 'env_one' }), error => error.code === 'director_external_environment_changed');
  assert.equal(f.service.mcpAuthoring.get(id).project.revision, 1);
});
