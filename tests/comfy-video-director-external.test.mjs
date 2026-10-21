import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, rename, readFile, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as pause, setImmediate as nextTurn } from 'node:timers/promises';
import { createComfyVideoProjects } from '../backend/comfy-video-projects.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';
import { createComfyVideoService } from '../backend/comfy-video-service.mjs';
import { h3RefFixtureSchemas, h3RefFixtureSettings } from './helpers/comfy-video-h3-ref-fixture.mjs';

const operationId = 'b2021021-1111-4000-8000-111111111111';
const key = { workId: 'director-work', operationId, fingerprint: 'a'.repeat(64) };
const scene = { id: 'shot-two', name: 'Only this independent cut', settings: { recipeId: 'ltx23', mode: 'text', prompt: 'A blue paper boat drifts left.',
  width: 640, height: 384, frames: 49, fps: 24, seed: 42, models: { primary: 'fixture.safetensors' }, output: { format: 'mp4' } }, random: false, trimStart: 0, trimEnd: 2, continuation: null };
const intent = () => ({ ...key, scene: structuredClone(scene), name: 'External shot', autoReleaseMemory: false });
const reserve = (patch = {}) => ({ environmentId: 'env', requestId: operationId, requestFingerprint: key.fingerprint,
  mcpComposerRequest: true, mcpComposerKind: 'video', status: 'submitting', ...patch });
async function waitFor(check, message = 'The exact fixture operation did not settle.') {
  const deadline = performance.now() + 15000;
  while (performance.now() < deadline) { const value = await check(); if (value) return value; await pause(10); }
  assert.fail(message);
}
async function fixture(t, overrides = {}) {
  const parent = await ensureDevelopmentDirectory(undefined, 'runs', 'director-mcp-stage-b2-2026-10-21', 'video-bridge-tests');
  const directory = await mkdtemp(path.join(parent, 'owner-'));
  const state = { submitted: 0, admitted: 0, canceled: [], sources: 0, media: 0, inspector: 0, activity: [], jobs: new Map(), controls: {} };
  const options = { directory, pollMs: 5, getEnvironment: id => { if (!['env', 'other'].includes(id)) throw Object.assign(Error('Unknown environment'), { statusCode: 404 }); return { id }; },
    onActivity: value => state.activity.push(value),
    async generate(environmentId, body, admission) {
      await state.controls.beforeAdmission?.(admission);
      await admission.assertExecutionAdmission(); await admission.assertExecutionAdmission();
      const promptId = 'native-exact-' + ++state.submitted;
      const row = admission.jobReservation;
      Object.assign(row, { promptId, environmentId, origin: 'composer-video', status: state.controls.queued ? 'queued' : 'complete', outputsFinalized: !state.controls.queued,
        settings: structuredClone(body.settings), files: state.controls.queued ? [] : [{ filename: promptId + '.mp4', mimeType: 'video/mp4', url: '/api/fixture/' + promptId }] });
      state.jobs.set(promptId, row);
      await state.controls.afterAck?.(row);
      return { prompt_id: promptId, job: structuredClone(row), settings: structuredClone(body.settings), graph: { nodes: [] } };
    },
    async getJob(environmentId, promptId) { const row = state.jobs.get(promptId); if (!row || row.environmentId !== environmentId) throw Object.assign(Error('Missing exact native job'), { statusCode: 404 }); return structuredClone(row); },
    async cancelJob(environmentId, promptId) { state.canceled.push({ environmentId, promptId }); const row = state.jobs.get(promptId); row.status = 'canceled'; row.outputsFinalized = true; },
    sources: { clone() { state.sources++; assert.fail('No automatic environment transfer'); }, source() { state.sources++; assert.fail('No generated predecessor frame'); } },
    media: { frame() { state.media++; assert.fail('No preceding frame preparation'); }, export() { state.media++; assert.fail('No assembly'); } },
    prepareTakeInspection() { state.inspector++; assert.fail('No local take inspector'); },
    ...overrides };
  let service = await createComfyVideoProjects(options);
  t.after(async () => { state.controls.beforeAdmission = undefined; state.controls.afterAck = undefined; await service.close();
    assert.equal(path.dirname(directory), parent); assert.ok(path.basename(directory).startsWith('owner-')); await rm(directory, { recursive: true, force: true }); });
  const admission = reservation => ({ jobReservation: reservation, assertExecutionAdmission: async () => { state.admitted++; reservation.mcpComposerDispatchPrepared = true; } });
  return { get service() { return service; }, state, directory, admission,
    async restart() { await service.close(); service = await createComfyVideoProjects(options); },
    async readFile(id) { return JSON.parse(await readFile(path.join(directory, id + '.json'), 'utf8')); } };
}

test('concurrent ensure and start preserve one immutable child/run and submit one exact native request', { timeout: 30000 }, async t => {
  const f = await fixture(t), [first, second] = await Promise.all([f.service.directorExternal.ensure('env', intent()), f.service.directorExternal.ensure('env', intent())]);
  assert.equal(first.project.id, second.project.id); assert.deepEqual([first.reused, second.reused].sort(), [false, true]);
  assert.equal((await readdir(f.directory)).filter(name => name.endsWith('.json')).length, 1);
  const reservation = reserve(), results = await Promise.all([f.service.directorExternal.start('env', key, f.admission(reservation)), f.service.directorExternal.start('env', key, f.admission(reservation))]);
  assert.equal(results[0].run.id, results[1].run.id); assert.deepEqual(results.map(row => row.reused).sort(), [false, true]);
  const observation = await waitFor(async () => { const result = await f.service.directorExternal.get('env', key, { jobReservation: reservation }); return result.candidate?.status === 'complete' && result.run.status === 'complete' && result; });
  assert.equal(f.state.submitted, 1); assert.equal(f.state.admitted, 2);
  assert.deepEqual(observation.candidate.settings, scene.settings); assert.equal(observation.candidate.runId, results[0].run.id);
  assert.equal(observation.project.scenes[0].selectedCandidateId, null, 'A native file is never an external Film accepted or reviewed take.');
  assert.equal(observation.project.scenes.length, 1); assert.equal(observation.project.timeline.length, 0);
  assert.equal(f.state.sources + f.state.media + f.state.inspector, 0);
  assert.deepEqual(f.state.activity, []); assert.deepEqual(f.service.activityEvents(), [], 'Private children do not expose a mutable public Video activity entry.');
  const replay = await f.service.directorExternal.start('env', key, f.admission(reservation)); assert.equal(replay.reused, true); assert.equal(f.state.submitted, 1);
});

test('ownership, immutable input and native reservations cannot be substituted', { timeout: 30000 }, async t => {
  const f = await fixture(t); await f.service.directorExternal.ensure('env', intent());
  await assert.rejects(f.service.directorExternal.ensure('env', { ...intent(), scene: { ...scene, settings: { ...scene.settings, seed: 43 } } }), { statusCode: 409 });
  await assert.rejects(f.service.directorExternal.ensure('other', intent()), { statusCode: 409 });
  await assert.rejects(f.service.directorExternal.get('env', { ...key, fingerprint: 'b'.repeat(64) }), { statusCode: 409 });
  await assert.rejects(f.service.directorExternal.start('env', key, f.admission(reserve({ requestFingerprint: 'b'.repeat(64) }))), { statusCode: 409 });
  await assert.rejects(f.service.directorExternal.start('env', key, f.admission(reserve({ environmentId: 'other' }))), { statusCode: 409 });
  await assert.rejects(f.service.directorExternal.ensure('env', { ...intent(), scene: { ...scene, random: true } }), { statusCode: 400 });
  await assert.rejects(f.service.directorExternal.ensure('env', { ...intent(), scene: { ...scene, continuation: { sceneId: 'prior' } } }), { statusCode: 400 });
  assert.equal(f.state.submitted, 0);
});

test('external children stay out of ordinary Video work lists and cannot be mutated through public owner methods', { timeout: 30000 }, async t => {
  const f = await fixture(t), created = await f.service.directorExternal.ensure('env', intent()), project = created.project;
  assert.equal((await f.service.list('env')).items.length, 0); assert.equal((await f.service.listAll()).items.length, 0);
  for (const mutation of [() => f.service.save('env', project.id, { revision: project.revision, name: 'overwrite' }),
    () => f.service.duplicate('env', project.id, { revision: project.revision }),
    () => f.service.delete('env', project.id, { revision: project.revision }),
    () => f.service.restore('env', project.id, { revision: project.revision }),
    () => f.service.generate('env', project.id, { revision: project.revision, sceneIds: [scene.id] }),
    () => f.service.stop('env', project.id), () => f.service.exportProject('env', project.id, { revision: project.revision }),
    () => f.service.saveExport('env', project.id, 'export', { revision: project.revision }),
    () => f.service.deleteExport('env', project.id, 'export', { revision: project.revision }),
    () => f.service.restoreExport('env', project.id, 'export', { revision: project.revision }),
    () => f.service.cancelExport('env', project.id, 'export'),
    () => f.service.setMusicVideoMetadata('env', project.id, { revision: project.revision, musicVideo: { workId: key.workId } }),
    () => f.service.configureDirectorVerification('env', project.id, {}),
    () => f.service.handle({ method: 'POST', path: `/api/comfy/environments/env/video/projects/${project.id}/stop`, body: key }),
    () => f.service.removeTake('env', project.id, { revision: project.revision, sceneId: scene.id, promptId: 'guessed' })])
    await assert.rejects(mutation, { statusCode: 403 });
  assert.equal((await f.service.get('env', project.id)).revision, project.revision);
  const ordinary = await f.service.create('env', { draft: scene.settings, externalDirector: { ...key }, workspace: 'director-external' });
  assert.equal(ordinary.externalDirector, undefined); assert.equal((await f.service.list('env')).items.length, 1);
});

test('a lost native ACK recovers only the exact recorded job after restart without resubmission', { timeout: 30000 }, async t => {
  const f = await fixture(t), created = await f.service.directorExternal.ensure('env', intent()), reservation = reserve();
  f.state.controls.afterAck = async () => { throw Error('Synthetic lost return after native owner persisted its ACK'); };
  await f.service.directorExternal.start('env', key, f.admission(reservation));
  await waitFor(async () => (await f.readFile(created.project.id)).run?.status === 'failed');
  await f.restart();
  const replay = await f.service.directorExternal.start('env', key, f.admission(reservation)); assert.equal(replay.reused, true);
  const recovered = await f.service.directorExternal.get('env', key, { jobReservation: reservation });
  assert.equal(recovered.run.status, 'complete'); assert.equal(recovered.candidate.promptId, reservation.promptId); assert.equal(recovered.candidate.files.length, 1);
  assert.equal(f.state.submitted, 1); assert.equal(recovered.project.scenes[0].selectedCandidateId, null);
  const revision = recovered.project.revision, second = await f.service.directorExternal.get('env', key, { jobReservation: reservation });
  assert.equal(second.project.revision, revision, 'Unchanged observation does not bump authoring revision.');
});

test('missing native ACK remains inspectable after restart and never launches the same operation again', { timeout: 30000 }, async t => {
  const f = await fixture(t), created = await f.service.directorExternal.ensure('env', intent()), reservation = reserve();
  f.state.controls.beforeAdmission = async admission => { await admission.assertExecutionAdmission(); throw Error('Synthetic unknown after dispatch preparation'); };
  await f.service.directorExternal.start('env', key, f.admission(reservation));
  await waitFor(async () => (await f.readFile(created.project.id)).run?.status === 'failed');
  await f.restart();
  const replay = await f.service.directorExternal.start('env', key, f.admission(reservation));
  const observed = await f.service.directorExternal.get('env', key, { jobReservation: reservation });
  assert.equal(replay.reused, true); assert.equal(observed.run.nativeDispatchPrepared, true); assert.equal(observed.nativeJob.mcpComposerDispatchPrepared, true);
  assert.equal(observed.candidate, undefined); assert.equal(f.state.submitted, 0);
  const stopped = await f.service.directorExternal.stop('env', key, { jobReservation: reservation });
  assert.deepEqual(f.state.canceled, [], 'No native prompt receipt means no environment-wide interrupt or guessed job cancel.');
  assert.equal(stopped.run.id, observed.run.id); assert.equal(stopped.nativeJob.mcpComposerDispatchPrepared, true);
  assert.equal((await readdir(f.directory)).filter(name => name.endsWith('.json')).length, 1);
});

test('an ACK-to-child-write gap is repaired from the same native reservation while preserving run identity', { timeout: 30000 }, async t => {
  let blockCandidate = false;
  const f = await fixture(t, { persistRename: async (from, to) => { const value = JSON.parse(await readFile(from, 'utf8'));
    if (blockCandidate && value.scenes[0].candidates.length) throw Object.assign(Error('Synthetic candidate receipt disk failure'), { code: 'EIO' });
    return rename(from, to); } });
  const created = await f.service.directorExternal.ensure('env', intent()), reservation = reserve();
  f.state.controls.afterAck = async () => { blockCandidate = true; };
  const started = await f.service.directorExternal.start('env', key, f.admission(reservation));
  await waitFor(async () => (await f.readFile(created.project.id)).run?.status === 'failed'); blockCandidate = false;
  await waitFor(async () => { const value = await f.service.directorExternal.get('env', key, { jobReservation: reservation }); return value.candidate?.status === 'complete' && value; });
  const recovered = await f.service.directorExternal.get('env', key, { jobReservation: reservation });
  assert.equal(recovered.run.id, started.run.id); assert.equal(recovered.candidate.runId, started.run.id); assert.equal(f.state.submitted, 1);
});

test('restart recovery keeps a queued native job active and exact cancel cannot interrupt another job', { timeout: 30000 }, async t => {
  const f = await fixture(t), created = await f.service.directorExternal.ensure('env', intent()), reservation = reserve(); f.state.controls.queued = true;
  await f.service.directorExternal.start('env', key, f.admission(reservation));
  await waitFor(() => reservation.promptId); await f.restart();
  const active = await f.service.directorExternal.get('env', key, { jobReservation: reservation }); assert.equal(active.run.status, 'running');
  const other = reserve({ requestId: 'b2021021-2222-4000-8000-222222222222' });
  await assert.rejects(f.service.directorExternal.stop('env', key, { jobReservation: other }), { statusCode: 409 });
  assert.equal(f.state.canceled.length, 0);
  const canceled = await f.service.directorExternal.stop('env', key, { jobReservation: reservation });
  assert.equal(canceled.run.status, 'canceled'); assert.deepEqual(f.state.canceled, [{ environmentId: 'env', promptId: reservation.promptId }]);
  assert.equal(f.state.submitted, 1); assert.equal((await f.service.get('env', created.project.id)).scenes[0].candidates.length, 1);
});

test('corrupt immutable scene input is preserved and rejected at restart rather than silently reused', { timeout: 30000 }, async t => {
  const f = await fixture(t), created = await f.service.directorExternal.ensure('env', intent());
  await f.service.close(); const stored = await f.readFile(created.project.id); stored.scenes[0].settings.prompt = 'A changed scene';
  await writeFile(path.join(f.directory, created.project.id + '.json'), JSON.stringify(stored));
  await assert.rejects(f.restart(), { statusCode: 409 });
  assert.equal((await f.readFile(created.project.id)).scenes[0].settings.prompt, 'A changed scene'); assert.equal(f.state.submitted, 0);
  await nextTurn();
});

test('a stopped preparation never submits after its late asynchronous preparation returns', { timeout: 30000 }, async t => {
  const f = await fixture(t), created = await f.service.directorExternal.ensure('env', intent()), reservation = reserve();
  let release, entered;
  const preparing = new Promise(resolve => { entered = resolve; });
  f.state.controls.beforeAdmission = async () => { entered(); await new Promise(resolve => { release = resolve; }); };
  await f.service.directorExternal.start('env', key, f.admission(reservation)); await preparing;
  await f.service.directorExternal.stop('env', key, { jobReservation: reservation }); release();
  await waitFor(async () => (await f.readFile(created.project.id)).run?.status === 'canceled');
  assert.equal(f.state.submitted, 0); assert.equal(f.state.admitted, 0); assert.equal(reservation.mcpComposerDispatchPrepared, undefined);
  assert.deepEqual(f.state.canceled, [], 'No environment-wide or guessed-job interrupt is issued.');
});

test('a foreign native job cannot repair an ACK gap even when its prompt ID matches', { timeout: 30000 }, async t => {
  const f = await fixture(t), created = await f.service.directorExternal.ensure('env', intent()), reservation = reserve();
  f.state.controls.afterAck = async row => { f.state.jobs.set(row.promptId, { ...row, requestFingerprint: 'b'.repeat(64) }); throw Error('Synthetic lost ACK'); };
  await f.service.directorExternal.start('env', key, f.admission(reservation));
  await waitFor(async () => (await f.readFile(created.project.id)).run?.status === 'failed'); await f.restart();
  const observed = await f.service.directorExternal.get('env', key, { jobReservation: reservation });
  assert.equal(observed.nativeJob, undefined); assert.equal(observed.candidate, undefined); assert.match(observed.nativeError, /do not resubmit/);
  assert.equal(f.state.submitted, 1); assert.equal(observed.project.scenes[0].candidates.length, 0);
});

test('the shared worker forwards the original reservation through the real Video preparation and native admission path', { timeout: 30000 }, async t => {
  let f, nativePosts = 0, admitted = 0;
  const service = createComfyVideoService({ getEnvironment: id => ({ id }), check: async () => ({ connection: 'connected' }), request: async () => h3RefFixtureSchemas(),
    sources: { get() {}, upload: async (environmentId, sourceId) => 'awiw_video_inputs/' + sourceId + '.png', close() {} },
    submit: async (environment, body) => {
      nativePosts++; await body.assertExecutionAdmission();
      Object.assign(body.jobReservation, { promptId: 'native-compiled', environmentId: environment.id, origin: 'composer-video', status: 'complete', outputsFinalized: true,
        settings: structuredClone(body.video.settings), files: [{ filename: 'compiled.mp4', mimeType: 'video/mp4', url: '/api/fixture/compiled' }] });
      f.state.jobs.set('native-compiled', body.jobReservation);
      return { prompt_id: 'native-compiled', job: structuredClone(body.jobReservation) };
    } });
  t.after(() => service.close()); f = await fixture(t, { generate: service.generate });
  const input = intent(); input.scene.settings = h3RefFixtureSettings();
  await f.service.directorExternal.ensure('env', input); const reservation = reserve();
  await f.service.directorExternal.start('env', key, { jobReservation: reservation, assertExecutionAdmission: async () => { admitted++; reservation.mcpComposerDispatchPrepared = true; } });
  const observed = await waitFor(async () => { const value = await f.service.directorExternal.get('env', key, { jobReservation: reservation }); return value.run.status === 'complete' && value; });
  assert.equal(nativePosts, 1); assert.equal(admitted, 1); assert.equal(observed.nativeJob.requestId, operationId);
  assert.equal(observed.candidate.promptId, 'native-compiled'); assert.equal(observed.candidate.settings.recipeId, input.scene.settings.recipeId);
  assert.equal(observed.project.scenes[0].selectedCandidateId, null);
});

test('300 retained external child records do not consume ordinary saved-work capacity across create duplicate restore and restart', { timeout: 30000 }, async t => {
  const f = await fixture(t);
  for (let n = 1; n <= 300; n++) await f.service.directorExternal.ensure('env', { ...intent(),
    operationId: `b2021021-0000-4000-8000-${String(n).padStart(12, '0')}`, fingerprint: n.toString(16).padStart(64, '0') });
  assert.equal((await readdir(f.directory)).filter(name => name.endsWith('.json')).length, 300);
  assert.deepEqual((await f.service.list('env')).items, []);
  const ordinary = await f.service.create('env', { draft: scene.settings });
  const duplicate = await f.service.duplicate('env', ordinary.id, { revision: ordinary.revision });
  const deleted = await f.service.delete('env', ordinary.id, { revision: ordinary.revision });
  await f.service.restore('env', ordinary.id, { revision: deleted.revision });
  await f.restart();
  assert.equal((await f.service.list('env')).items.length, 2);
  assert.equal((await f.service.get('env', duplicate.id)).id, duplicate.id);
  const retainedKey = { workId: key.workId, operationId: 'b2021021-0000-4000-8000-000000000001', fingerprint: '1'.padStart(64, '0') };
  const retained = await f.service.directorExternal.get('env', retainedKey);
  assert.equal(retained.run, null); assert.equal(retained.project.externalDirector.operationId, retainedKey.operationId);
  assert.equal((await readdir(f.directory)).filter(name => name.endsWith('.json')).length, 302, 'All internal child files and ordinary works remain intact.');
});

test('ordinary Video MV and legacy records keep their shared 300-work quota while an internal child is retained', { timeout: 30000 }, async t => {
  const f = await fixture(t), ordinary = await f.service.create('env', { draft: scene.settings });
  const mv = await f.service.createMusicVideo('env', { scenes: [scene] }, { workId: 'music-video-work' });
  const legacy = await f.service.create('env', { scenes: [scene, { ...structuredClone(scene), id: 'second-shot' }] });
  const template = await f.readFile(ordinary.id);
  await Promise.all(Array.from({ length: 297 }, (_, n) => {
    const id = `b2021021-4444-4000-8000-${String(n).padStart(12, '0')}`; return writeFile(path.join(f.directory, id + '.json'), JSON.stringify({ ...template, id }));
  }));
  await f.restart();
  assert.equal((await f.service.get('env', mv.id)).workspace, 'music-video');
  assert.equal((await f.service.get('env', legacy.id)).scenes.length, 2);
  const child = await f.service.directorExternal.ensure('env', intent());
  await assert.rejects(f.service.create('env', { draft: scene.settings }), { statusCode: 409 });
  await assert.rejects(f.service.duplicate('env', ordinary.id, { revision: ordinary.revision }), { statusCode: 409 });
  const removed = await f.service.delete('env', ordinary.id, { revision: ordinary.revision });
  const replacement = await f.service.create('env', { draft: scene.settings });
  await assert.rejects(f.service.restore('env', ordinary.id, { revision: removed.revision }), { statusCode: 409 });
  await f.service.delete('env', replacement.id, { revision: replacement.revision });
  await f.service.restore('env', ordinary.id, { revision: removed.revision });
  await f.restart();
  assert.equal((await f.service.directorExternal.get('env', key)).project.id, child.project.id);
  assert.equal((await f.service.list('env')).items.length, 299, 'The existing public list still hides the one MV work but keeps ordinary and legacy Video works.');
});
