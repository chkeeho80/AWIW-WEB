import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir, symlink, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createComfyVideoProjects } from '../backend/comfy-video-projects.mjs';

const draft = { recipeId: 'ltx23', prompt: 'A paper boat on a pond', width: 640, height: 384, frames: 49, fps: 24, seed: 3, models: { primary: 'ltx.safetensors' }, output: { embedWorkflow: true } };
const scene = (id, more = {}) => ({ id, name: id, settings: structuredClone(draft), random: false, selectedCandidateId: null, trimStart: 0, trimEnd: null, ...more });
const timelineClip = (id, promptId, more = {}) => ({ id, name: id, source: { kind: 'job', promptId, fileIndex: 0 }, trimStart: 0, trimEnd: null, ...more });
const doneJob = (id, more = {}) => ({ promptId: id, environmentId: 'env', origin: 'composer-video', status: 'complete', outputsFinalized: true, settings: structuredClone(draft), files: [{ filename: id + '.mp4', mimeType: 'video/mp4', url: '/api/comfy/file/' + id }], ...more });

async function fixture(t, overrides = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-video-projects-')), records = new Map(), assets = new Map(), probes = [], submissions = [], frames = [], exports = [], canceled = [];
  let autoComplete = true, mediaWait = null, count = 0;
  const options = {
    directory, pollMs: 5,
    getEnvironment(id) { if (!['env', 'other'].includes(id)) throw Object.assign(new Error('Unknown environment'), { statusCode: 404 }); return { id }; },
    async generate(env, { settings }) {
      const id = 'job-' + ++count; submissions.push(structuredClone(settings));
      const job = doneJob(id, { settings: structuredClone(settings), status: autoComplete ? 'complete' : 'queued', files: autoComplete ? doneJob(id).files : [] });
      records.set(id, job); return { job: structuredClone(job), settings, graph: { nodes: [] } };
    },
    async getJob(env, id) { const job = records.get(id); if (!job || job.environmentId !== env) throw Object.assign(new Error('Not this environment'), { statusCode: 404 }); return structuredClone(job); },
    async cancelJob(env, id) { canceled.push(id); records.set(id, { ...records.get(id), status: 'canceled', outputsFinalized: true }); },
    sources: { async source(env, body) { assert.match(body.dataUrl, /^data:image\/png/); return { id: 'frame-source' }; } },
    media: {
      async probe(env, { source }) {
        probes.push(structuredClone(source));
        if (source.kind === 'asset') {
          const asset = assets.get(source.assetId);
          if (!asset || asset.environmentId !== env) throw Object.assign(new Error('Video asset unavailable'), { statusCode: 404 });
          return structuredClone(asset.info);
        }
        return { duration: 2, width: 640, height: 384, fps: 24, filename: source.promptId + '.mp4', url: '/api/comfy/file/' + source.promptId };
      },
      async frame(env, value) { frames.push(value); return { dataUrl: 'data:image/png;base64,YQ==', name: 'frame.png' }; },
      async export(env, value) { exports.push(value); if (mediaWait) await mediaWait(value.signal); return { id: value.exportId, url: '/api/comfy/export/' + value.exportId, duration: 2, width: value.width || 640, height: value.height || 384, fps: value.fps || 24 }; },
    }, ...overrides,
  };
  let service = await createComfyVideoProjects(options);
  t.after(async () => { await service.close(); assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); });
  const call = (path = '', body, method = body ? 'POST' : 'GET', env = 'env') => service.handle({ path: `/api/comfy/environments/${env}/video/projects${path}`, method, body });
  return { get service() { return service; }, call, records, assets, probes, submissions, frames, exports, canceled, directory,
    setAuto(value) { autoComplete = value; }, waitExport(value) { mediaWait = value; },
    async restart() { await service.close(); service = await createComfyVideoProjects(options); },
  };
}
async function settled(f, id) {
  for (let n = 0; n < 200; n++) {
    const project = (await f.call('/' + id)).data;
    if (!['running', 'stopping'].includes(project.run?.status) && !project.exports.some(item => item.status === 'exporting')) return project;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('Project did not settle.');
}

test('video project draft persists with revision protection and environment isolation', async t => {
  const f = await fixture(t), created = (await f.call('', { draft, name: 'River film', random: false })).data;
  assert.equal(created.revision, 1); assert.equal(created.scenes.length, 1); assert.deepEqual(created.scenes[0].settings, draft);
  const saved = (await f.call(`/${created.id}/save`, { revision: 1, name: 'Evening film', scenes: [scene('scene-a'), scene('scene-b')] })).data;
  assert.equal(saved.revision, 2);
  await assert.rejects(f.call(`/${created.id}/save`, { revision: 1, scenes: [scene('lost')] }), error => error.statusCode === 409);
  await assert.rejects(f.call('/' + created.id, undefined, 'GET', 'other'), error => error.statusCode === 404);
  await f.restart(); assert.equal((await f.call('/' + created.id)).data.name, 'Evening film');
  assert.equal((await f.call()).data.items[0].sceneCount, 2);
  assert.equal((await readdir(f.directory)).filter(name => name.endsWith('.tmp')).length, 0);
});

test('scene validation rejects empty plans, cycle references, injected jobs and graphs', async t => {
  const f = await fixture(t), project = (await f.call('', {})).data;
  const save = scenes => f.call(`/${project.id}/save`, { revision: project.revision, scenes });
  await assert.rejects(save([]), /1 to 96/);
  await assert.rejects(save([scene('x'), scene('x')]), /unique/);
  await assert.rejects(save([scene('a', { continuation: { sceneId: 'b' } }), scene('b')]), /earlier scene/);
  await assert.rejects(save([scene('a', { selectedCandidateId: 'fake', candidates: [doneJob('fake')] })]), /recorded results/);
  await assert.rejects(save([scene('a', { settings: { graph: { nodes: [] } } })]), /without a graph/);
  await assert.rejects(save([scene('a', { trimStart: 2, trimEnd: 1 })]), /trim/);
  await assert.rejects(save([scene('../outside')]), /valid scene/);
  assert.equal((await f.call('/' + project.id)).data.revision, 1);
});

test('audio choices survive project saves and restart without rewriting a generated take', async t => {
  const f = await fixture(t), audioDraft = { ...draft, generateAudio: true, models: { ...draft.models, audioVae: 'LTX23_audio_vae_bf16.safetensors' } };
  const project = (await f.call('', { scenes: [scene('audio', { settings: audioDraft })] })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: ['audio'] });
  const completed = await settled(f, project.id);
  assert.equal(f.submissions[0].generateAudio, true);
  assert.equal(f.submissions[0].models.audioVae, audioDraft.models.audioVae);
  const changed = structuredClone(completed.scenes); changed[0].settings.generateAudio = false;
  const saved = (await f.call(`/${project.id}/save`, { revision: completed.revision, scenes: changed })).data;
  assert.equal(saved.scenes[0].settings.generateAudio, false);
  assert.equal(saved.scenes[0].candidates[0].settings.generateAudio, true);
  await f.restart(); const restored = (await f.call('/' + project.id)).data;
  assert.equal(restored.scenes[0].settings.generateAudio, false);
  assert.deepEqual(restored.scenes[0].candidates[0].settings, completed.scenes[0].candidates[0].settings);
  for (const generateAudio of ['true', 1, null, {}]) {
    await assert.rejects(f.call(`/${project.id}/save`, { revision: restored.revision, scenes: [scene('audio', { settings: { ...audioDraft, generateAudio } })] }), { statusCode: 400 });
  }
  const legacy = (await f.call('', { draft })).data;
  assert.equal(Object.hasOwn(legacy.scenes[0].settings, 'generateAudio'), false, 'Old recipes retain their original saved settings.');
});

test('generation runs sequentially in timeline order and keeps immutable candidate settings', async t => {
  const f = await fixture(t), project = (await f.call('', { scenes: [scene('first'), scene('second', { settings: { ...draft, prompt: 'A swan passes' } })] })).data;
  const started = await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: ['second', 'first'] });
  assert.equal(started.status, 202); assert.deepEqual(started.data.run.sceneIds, ['first', 'second']);
  const completed = await settled(f, project.id);
  assert.equal(completed.run.status, 'complete'); assert.equal(f.submissions.length, 2);
  assert.equal(f.submissions[0].prompt, draft.prompt); assert.equal(completed.scenes[1].selectedCandidateId, 'job-2');
  const changed = structuredClone(completed.scenes); changed[0].settings.prompt = 'Changed scene plan';
  const saved = (await f.call(`/${project.id}/save`, { revision: completed.revision, scenes: changed })).data;
  assert.equal(saved.scenes[0].candidates[0].settings.prompt, draft.prompt);
  assert.deepEqual([...f.service.referencedPromptIds()], ['job-1', 'job-2']);
});

test('active sequence blocks scene mutation and stop cancels only its owned current job', async t => {
  const f = await fixture(t); f.setAuto(false);
  const project = (await f.call('', { scenes: [scene('first'), scene('second')] })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: ['first', 'second'] });
  while (!f.submissions.length) await new Promise(resolve => setTimeout(resolve, 2));
  let running;
  do { await new Promise(resolve => setTimeout(resolve, 2)); running = (await f.call('/' + project.id)).data; } while (!running.run.currentPromptId);
  assert.equal(f.service.busy('env'), true); assert.equal(f.service.busy('other'), false);
  await assert.rejects(f.call(`/${project.id}/save`, { revision: running.revision, scenes: running.scenes }), error => error.statusCode === 409);
  await f.call(`/${project.id}/stop`, {});
  const finished = await settled(f, project.id);
  assert.equal(finished.run.status, 'canceled'); assert.deepEqual(f.canceled, ['job-1']); assert.equal(f.submissions.length, 1);
});

test('continuation uses the previous selected trimmed take, preserves dependency and reports stale selection', async t => {
  const f = await fixture(t); f.records.set('imported', doneJob('imported')); f.records.set('other-take', doneJob('other-take'));
  const project = (await f.call('', { scenes: [scene('first', { importPromptId: 'imported', trimEnd: 1.5 }), scene('next', { continuation: { sceneId: 'first', candidateId: 'imported' } })] })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: ['next'] });
  const generated = await settled(f, project.id);
  assert.equal(generated.run.status, 'complete'); assert.equal(f.frames[0].promptId, 'imported'); assert.equal(f.frames[0].time, 1.5 - 1 / 24);
  assert.equal(f.submissions[0].sourceId, 'frame-source'); assert.equal(f.submissions[0].mode, 'image');
  assert.equal(generated.scenes[1].candidates[0].continuation.candidateId, 'imported'); assert.equal(generated.scenes[1].staleContinuation, false);
  const changed = structuredClone(generated.scenes); changed[0].importPromptId = 'other-take';
  const saved = (await f.call(`/${project.id}/save`, { revision: generated.revision, scenes: changed })).data;
  assert.equal(saved.scenes[1].staleContinuation, true);
});

test('candidate imports are owned jobs and candidate bodies cannot alter a saved recipe', async t => {
  const f = await fixture(t); f.records.set('good', doneJob('good')); f.records.set('wrong', doneJob('wrong', { environmentId: 'other' }));
  const project = (await f.call('', { scenes: [scene('first', { importPromptId: 'good' })] })).data;
  const rows = structuredClone(project.scenes); rows[0].candidates[0].settings.prompt = 'Injected';
  const saved = (await f.call(`/${project.id}/save`, { revision: project.revision, scenes: rows })).data;
  assert.equal(saved.scenes[0].candidates[0].settings.prompt, draft.prompt);
  await assert.rejects(f.call('', { scenes: [scene('bad', { importPromptId: 'wrong' })] }), error => error.statusCode === 404);
});

test('job polling does not bump the content revision for ephemeral progress', async t => {
  const f = await fixture(t); f.setAuto(false);
  const project = (await f.call('', { draft })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: [project.scenes[0].id] });
  let running;
  do { await new Promise(resolve => setTimeout(resolve, 2)); running = (await f.call('/' + project.id)).data; } while (!running.run.currentPromptId);
  const revision = running.revision; f.records.get('job-1').progress = { percent: 25 };
  const refreshed = (await f.call('/' + project.id)).data;
  assert.equal(refreshed.revision, revision); assert.deepEqual(refreshed.scenes[0].candidates[0].progress, { percent: 25 });
});

test('restart preserves completed takes, marks unfinished sequence interrupted and never resubmits', async t => {
  const f = await fixture(t); f.setAuto(false);
  const project = (await f.call('', { scenes: [scene('first'), scene('second')] })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: ['first', 'second'] });
  let running;
  do { await new Promise(resolve => setTimeout(resolve, 2)); running = (await f.call('/' + project.id)).data; } while (!running.run.currentPromptId);
  await f.restart();
  const restored = (await f.call('/' + project.id)).data;
  assert.equal(restored.run.status, 'interrupted'); assert.equal(restored.scenes[0].candidates[0].promptId, 'job-1'); assert.equal(f.submissions.length, 1);
  await assert.rejects(f.call(`/${project.id}/generate`, { revision: restored.revision, sceneIds: ['first'] }), /queued or running/);
  f.records.set('job-1', doneJob('job-1'));
  const recovered = (await f.call('/' + project.id)).data;
  assert.equal(recovered.scenes[0].candidates[0].status, 'complete'); assert.equal(f.submissions.length, 1);
});

test('export snapshots selected takes and trim ranges and survives restart', async t => {
  const f = await fixture(t); f.records.set('good', doneJob('good'));
  const project = (await f.call('', { scenes: [scene('first', { importPromptId: 'good', trimStart: 0.2, trimEnd: 1.2 })], timeline: [timelineClip('clip-first', 'good', { trimStart: .2, trimEnd: 1.2 })] })).data;
  const response = await f.call(`/${project.id}/export`, { revision: project.revision, width: 512, height: 320, fps: 24 });
  assert.equal(response.status, 202); assert.equal(response.data.exports[0].status, 'exporting');
  const done = await settled(f, project.id);
  assert.equal(done.exports[0].status, 'complete'); assert.match(done.exports[0].url, /^\/api\/comfy\//);
  assert.deepEqual(f.exports[0].clips, [{ timelineId: 'clip-first', source: { kind: 'job', promptId: 'good', fileIndex: 0 }, trimStart: 0.2, trimEnd: 1.2 }]);
  await f.restart(); assert.equal((await f.call('/' + project.id)).data.exports[0].status, 'complete');
});

test('shutdown aborts export and records interruption without deleting source media', async t => {
  const f = await fixture(t); f.records.set('good', doneJob('good'));
  f.waitExport(signal => new Promise((resolve, reject) => { if (signal.aborted) reject(signal.reason); else signal.addEventListener('abort', () => reject(signal.reason), { once: true }); }));
  const project = (await f.call('', { scenes: [scene('first', { importPromptId: 'good' })], timeline: [timelineClip('clip-first', 'good')] })).data;
  await f.call(`/${project.id}/export`, { revision: project.revision });
  assert.equal(f.service.busy('env'), true);
  await f.restart();
  const restored = (await f.call('/' + project.id)).data;
  assert.equal(restored.exports[0].status, 'interrupted'); assert.equal(restored.scenes[0].candidates.length, 1); assert.equal(f.canceled.length, 0);
});

test('malformed persisted projects are preserved and not silently replaced', async t => {
  const f = await fixture(t), project = (await f.call('', {})).data;
  await f.service.close(); const path = join(f.directory, project.id + '.json'); await writeFile(path, '{invalid');
  await assert.rejects(f.restart(), /preserved/); assert.equal(await readFile(path, 'utf8'), '{invalid');
});

test('stop during submission waits for the acknowledgment and cancels that exact job', async t => {
  let release, started;
  const gate = new Promise(resolve => { release = resolve; }), began = new Promise(resolve => { started = resolve; });
  let record = doneJob('late-id', { status: 'queued', files: [] }); const canceled = [];
  const f = await fixture(t, {
    async generate() { started(); await gate; return { job: record, settings: draft }; },
    async getJob() { return structuredClone(record); },
    async cancelJob(env, id) { canceled.push(id); record = { ...record, status: 'canceled' }; },
  });
  const project = (await f.call('', { draft })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: [project.scenes[0].id] }); await began;
  const stopped = (await f.call(`/${project.id}/stop`, {})).data;
  assert.equal(stopped.run.status, 'stopping'); assert.deepEqual(canceled, []);
  release(); const final = await settled(f, project.id);
  assert.deepEqual(canceled, ['late-id']); assert.equal(final.run.status, 'canceled');
});

test('complete status arriving before the output file is finalized is retried', async t => {
  let reads = 0;
  const f = await fixture(t, {
    async generate() { return { job: doneJob('event-first', { files: [], outputsFinalized: false }), settings: draft }; },
    async getJob() { reads++; return doneJob('event-first', { ...(reads < 3 ? { files: [], outputsFinalized: false } : {}) }); },
  });
  const project = (await f.call('', { draft })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: [project.scenes[0].id] });
  const final = await settled(f, project.id);
  assert.equal(final.run.status, 'complete'); assert.ok(reads >= 3); assert.equal(final.scenes[0].candidates[0].files.length, 1);
});

test('project activity has stable IDs and is replayable after restart', async t => {
  const events = [], f = await fixture(t, { onActivity: event => events.push(event) });
  const project = (await f.call('', { draft })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: [project.scenes[0].id] });
  await settled(f, project.id); assert.equal(events[0].kind, 'video-project-run');
  assert.equal(events.at(-1).data.completed, 1); assert.equal(events.at(-1).data.total, 1);
  await f.restart(); const restored = f.service.activityEvents();
  assert.equal(restored.length, 1); assert.equal(restored[0].data.id, events[0].data.id); assert.equal(restored[0].data.status, 'complete');
});

test('project storage rejects a directory junction rather than writing through it', async t => {
  const f = await fixture(t), realDirectory = join(f.directory, 'target'), linked = join(f.directory, 'linked');
  await mkdir(realDirectory);
  try { await symlink(realDirectory, linked, 'junction'); }
  catch (error) { if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) { t.skip('Directory links unavailable'); return; } throw error; }
  await assert.rejects(createComfyVideoProjects({ directory: linked }), error => error.statusCode === 403);
  assert.deepEqual(await readdir(realDirectory), []); await unlink(linked);
});

async function memorySettled(f, id) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const project = (await f.call('/' + id)).data;
    if (project.run?.memoryRelease) return project;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('Run memory release did not settle.');
}

test('project memory release defaults on, supports persisted opt-out and preserves the choice on ordinary saves', async t => {
  let releases = 0;
  const f = await fixture(t, { async releaseMemory() { releases++; return { requested: true, reason: 'requested' }; } });
  const project = (await f.call('', { draft })).data; assert.equal(project.autoReleaseMemory, true);
  const disabled = (await f.call(`/${project.id}/save`, { revision: project.revision, autoReleaseMemory: false, scenes: project.scenes })).data;
  assert.equal(disabled.autoReleaseMemory, false);
  await f.restart(); const restored = (await f.call('/' + project.id)).data; assert.equal(restored.autoReleaseMemory, false);
  const saved = (await f.call(`/${project.id}/save`, { revision: restored.revision, scenes: restored.scenes, name: 'Keep opt-out' })).data;
  assert.equal(saved.autoReleaseMemory, false);
  await f.call(`/${project.id}/generate`, { revision: saved.revision, sceneIds: [saved.scenes[0].id] });
  const done = await settled(f, project.id); assert.equal(done.run.status, 'complete'); assert.equal(releases, 0); assert.equal(done.run.memoryRelease, undefined);
  await assert.rejects(f.call('', { draft, autoReleaseMemory: 'false' }), /whether to release/);
});

test('a two-scene run releases memory once after both results are saved, never between scenes', async t => {
  const observations = []; let f;
  f = await fixture(t, { async releaseMemory(environmentId) {
    const project = (await f.call()).data.items[0], stored = JSON.parse(await readFile(join(f.directory, `${project.id}.json`), 'utf8'));
    observations.push({ environmentId, submissions: f.submissions.length, status: stored.run.status, candidates: stored.scenes.map(scene => scene.candidates.at(-1)?.status) });
    return { requested: true, reason: 'requested' };
  } });
  const project = (await f.call('', { scenes: [scene('first'), scene('second')] })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: ['first', 'second'] });
  const done = await memorySettled(f, project.id);
  assert.deepEqual(observations, [{ environmentId: 'env', submissions: 2, status: 'complete', candidates: ['complete', 'complete'] }]);
  assert.deepEqual(done.run.memoryRelease, { requested: true, reason: 'requested' });
  assert.deepEqual(done.runs.find(item => item.id === done.run.id).memoryRelease, done.run.memoryRelease);
  await f.restart(); assert.deepEqual((await f.call('/' + project.id)).data.run.memoryRelease, done.run.memoryRelease); assert.equal(observations.length, 1);
});

test('shutdown interrupts a sequence without attempting an automatic memory release', async t => {
  let releases = 0;
  const f = await fixture(t, { async releaseMemory() { releases++; return { requested: true }; } }); f.setAuto(false);
  const project = (await f.call('', { scenes: [scene('first'), scene('second')] })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: ['first', 'second'] });
  while (!f.submissions.length) await new Promise(resolve => setTimeout(resolve, 2));
  await f.restart();
  assert.equal((await f.call('/' + project.id)).data.run.status, 'interrupted'); assert.equal(releases, 0); assert.equal(f.submissions.length, 1);
});

test('a failed memory release stays a separate warning and preserves the completed scene result', async t => {
  const f = await fixture(t, { async releaseMemory() { throw new Error('GPU cache release not available'); } });
  const project = (await f.call('', { draft })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: [project.scenes[0].id] });
  const done = await memorySettled(f, project.id);
  assert.equal(done.run.status, 'complete'); assert.equal(done.run.error, null); assert.equal(done.run.memoryRelease.requested, false); assert.equal(done.run.memoryRelease.reason, 'error');
  assert.match(done.run.memoryRelease.error, /not available/); assert.equal(done.scenes[0].candidates[0].status, 'complete'); assert.equal(done.scenes[0].candidates[0].files[0].filename, 'job-1.mp4');
});

test('LoRA phase and strengths plus chosen output format survive draft persistence and immutable generated takes', async t => {
  const f = await fixture(t), settings = { ...draft, loras: [{ name: 'Motion/flow.safetensors', strengthModel: 0.7, strengthClip: 0.4, phase: 'high' }], output: { folder: 'Projects/Film', embedWorkflow: false, format: 'webm' } };
  const project = (await f.call('', { scenes: [scene('first', { settings })] })).data;
  await f.restart(); const restored = (await f.call('/' + project.id)).data; assert.deepEqual(restored.scenes[0].settings, settings);
  await f.call(`/${project.id}/generate`, { revision: restored.revision, sceneIds: ['first'] });
  const done = await settled(f, project.id); assert.deepEqual(f.submissions[0], settings); assert.deepEqual(done.scenes[0].candidates[0].settings, settings);
  const changed = structuredClone(done.scenes); changed[0].settings.loras[0].strengthModel = 0.2; changed[0].settings.output.format = 'webp';
  const saved = (await f.call(`/${project.id}/save`, { revision: done.revision, scenes: changed })).data;
  assert.equal(saved.scenes[0].settings.output.format, 'webp'); assert.equal(saved.scenes[0].candidates[0].settings.output.format, 'webm'); assert.equal(saved.scenes[0].candidates[0].settings.loras[0].strengthModel, 0.7);
  for (const invalid of [{ loras: [{ name: 'bad.safetensors', strengthModel: 11 }] }, { loras: [{ name: 'bad.safetensors', phase: 'anything' }] }, { output: { format: 'executable' } }]) {
    await assert.rejects(f.call('', { draft: { ...draft, ...invalid } }), error => error.statusCode === 400);
  }
});

test('all selected export formats are forwarded to media, persisted and validated before launch', async t => {
  const f = await fixture(t); f.records.set('good', doneJob('good'));
  const project = (await f.call('', { scenes: [scene('first', { importPromptId: 'good' })], timeline: [timelineClip('clip-first', 'good')] })).data;
  let current = project;
  for (const format of ['mp4', 'webm', 'avi', 'webp']) {
    await f.call(`/${project.id}/export`, { revision: current.revision, format, width: 640, height: 384, fps: 12 });
    current = await settled(f, project.id); assert.equal(f.exports.at(-1).format, format); assert.equal(current.exports.at(-1).format, format); assert.equal(current.exports.at(-1).status, 'complete');
  }
  await assert.rejects(f.call(`/${project.id}/export`, { revision: current.revision, format: 'gif' }), error => error.statusCode === 400);
  assert.equal(f.exports.length, 4);
  await f.restart(); assert.deepEqual((await f.call('/' + project.id)).data.exports.map(item => item.format), ['mp4', 'webm', 'avi', 'webp']);
});

test('shutdown tracks an earlier memory-release worker when the same project starts another run', async t => {
  let releaseFirst, began, count = 0;
  const ready = new Promise(resolve => { began = resolve; }), gate = new Promise(resolve => { releaseFirst = resolve; });
  const f = await fixture(t, { async releaseMemory() { count++; if (count === 1) { began(); await gate; } return { requested: true }; } });
  const project = (await f.call('', { draft })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: [project.scenes[0].id] }); await ready;
  const completed = (await f.call('/' + project.id)).data;
  f.setAuto(false);
  await f.call(`/${project.id}/generate`, { revision: completed.revision, sceneIds: [project.scenes[0].id] });
  while (f.submissions.length < 2) await new Promise(resolve => setTimeout(resolve, 2));
  let closed = false; const close = f.service.close().then(() => { closed = true; });
  try { await new Promise(resolve => setTimeout(resolve, 25)); assert.equal(closed, false, 'An older unfinished worker must remain tracked until it can finish.'); }
  finally { releaseFirst(); await close; }
});

async function importTake(f, project, promptId, sceneId = project.scenes[0].id, changes = {}) {
  f.records.set(promptId, doneJob(promptId));
  const scenes = structuredClone(project.scenes), target = scenes.find(scene => scene.id === sceneId);
  Object.assign(target, changes, { importPromptId: promptId });
  return (await f.call(`/${project.id}/save`, { revision: project.revision, scenes })).data;
}
const takeBody = (project, promptId, sceneId = project.scenes[0].id) => ({ revision: project.revision, sceneId, promptId });

test('take removal persists without deleting output media, history, scene settings or exported sequences', async t => {
  const f = await fixture(t); f.records.set('older', doneJob('older'));
  let project = (await f.call('', { name: 'Keep project data', autoReleaseMemory: false, scenes: [scene('first', { importPromptId: 'older' })] })).data;
  project = await importTake(f, project, 'selected', 'first', { trimStart: .2, trimEnd: 1.2 });
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, timeline: [timelineClip('clip-selected', 'selected', { trimStart: .2, trimEnd: 1.2 })] })).data;
  await f.call(`/${project.id}/export`, { revision: project.revision }); project = await settled(f, project.id);
  const mediaPath = join(f.directory, 'older.mp4'); await writeFile(mediaPath, 'Existing source media must remain');
  const history = structuredClone([...f.records]);
  const result = await f.call(`/${project.id}/takes/remove`, takeBody(project, 'older'));
  assert.equal(result.data.revision, project.revision + 1); assert.equal(result.data.name, project.name); assert.equal(result.data.autoReleaseMemory, false);
  assert.deepEqual(result.data.scenes[0].candidates.map(item => item.promptId), ['selected']);
  assert.equal(result.data.scenes[0].selectedCandidateId, 'selected'); assert.equal(result.data.scenes[0].trimStart, .2); assert.equal(result.data.scenes[0].trimEnd, 1.2);
  assert.deepEqual(result.data.scenes[0].settings, project.scenes[0].settings); assert.deepEqual(result.data.run, project.run); assert.deepEqual(result.data.runs, project.runs); assert.deepEqual(result.data.exports, project.exports);
  assert.deepEqual([...f.records], history); assert.equal(await readFile(mediaPath, 'utf8'), 'Existing source media must remain'); assert.deepEqual(f.canceled, []);
  await f.restart(); const restored = (await f.call('/' + project.id)).data;
  assert.deepEqual(restored.scenes[0].candidates.map(item => item.promptId), ['selected']); assert.equal(restored.revision, result.data.revision);
  assert.deepEqual([...f.records], history); assert.equal(await readFile(mediaPath, 'utf8'), 'Existing source media must remain');
});

test('removing the selected take chooses the latest completed take and resets trims, then clears an empty scene', async t => {
  const f = await fixture(t); f.records.set('oldest', doneJob('oldest'));
  let project = (await f.call('', { scenes: [scene('first', { importPromptId: 'oldest' })] })).data;
  project = await importTake(f, project, 'newest-complete'); project = await importTake(f, project, 'remove-me', 'first', { trimStart: .5, trimEnd: 1.5 });
  project = await f.service.removeTake('env', project.id, takeBody(project, 'remove-me'));
  assert.equal(project.scenes[0].selectedCandidateId, 'newest-complete'); assert.equal(project.scenes[0].trimStart, 0); assert.equal(project.scenes[0].trimEnd, null);
  project = await f.service.removeTake('env', project.id, takeBody(project, 'newest-complete'));
  assert.equal(project.scenes[0].selectedCandidateId, 'oldest');
  project = await f.service.removeTake('env', project.id, takeBody(project, 'oldest'));
  assert.equal(project.scenes[0].selectedCandidateId, null); assert.deepEqual(project.scenes[0].candidates, []); assert.equal(project.scenes.length, 1);
});

test('selected fallback can retain another terminal failed take without rewriting run provenance', async t => {
  let count = 0;
  const f = await fixture(t, { async generate() { return { job: doneJob(`failed-${++count}`, { status: 'failed', files: [], error: 'Fixture failure' }), settings: draft }; } });
  f.records.set('older-complete', doneJob('older-complete'));
  let project = (await f.call('', { scenes: [scene('first', { importPromptId: 'older-complete' })] })).data;
  for (let i = 0; i < 2; i++) { await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: ['first'] }); project = await settled(f, project.id); }
  const provenance = { run: project.run, runs: project.runs };
  let removed = await f.service.removeTake('env', project.id, takeBody(project, 'failed-2'));
  assert.equal(removed.scenes[0].selectedCandidateId, 'older-complete', 'A completed result is preferred over a newer failed take');
  removed = await f.service.removeTake('env', project.id, takeBody(removed, 'older-complete'));
  assert.equal(removed.scenes[0].selectedCandidateId, 'failed-1'); assert.equal(removed.scenes[0].candidates[0].status, 'failed');
  assert.deepEqual({ run: removed.run, runs: removed.runs }, provenance);
});

test('take removal validates ownership and bodies and locks concurrent stale revisions', async t => {
  const f = await fixture(t); f.records.set('first-take', doneJob('first-take'));
  let project = (await f.call('', { scenes: [scene('first', { importPromptId: 'first-take' })] })).data;
  project = await importTake(f, project, 'second-take');
  const remove = body => f.call(`/${project.id}/takes/remove`, body);
  await assert.rejects(remove({ ...takeBody(project, 'first-take'), sceneId: 'not-here' }), { statusCode: 404 });
  await assert.rejects(remove(takeBody(project, 'not-here')), { statusCode: 404 });
  await assert.rejects(f.call(`/${project.id}/takes/remove`, takeBody(project, 'first-take'), 'POST', 'other'), { statusCode: 404 });
  for (const body of [{ ...takeBody(project, 'first-take'), promptId: '../bad' }, { ...takeBody(project, 'first-take'), sceneId: '' }, { ...takeBody(project, 'first-take'), revision: 0 }, { ...takeBody(project, 'first-take'), deleteFiles: true }]) await assert.rejects(remove(body), { statusCode: 400 });
  await assert.rejects(f.call(`/${project.id}/takes/remove`, undefined, 'GET'), { statusCode: 405 });
  assert.equal((await f.call('/' + project.id)).data.revision, project.revision);
  const results = await Promise.allSettled([remove(takeBody(project, 'first-take')), remove(takeBody(project, 'second-take'))]);
  assert.equal(results.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(results.find(item => item.status === 'rejected').reason.statusCode, 409);
  const current = (await f.call('/' + project.id)).data; assert.equal(current.revision, project.revision + 1); assert.equal(current.scenes[0].candidates.length, 1);
});

test('active generation, queued or running takes, and active exports cannot be removed', async t => {
  const f = await fixture(t); f.setAuto(false); f.records.set('completed', doneJob('completed'));
  const project = (await f.call('', { scenes: [scene('first', { importPromptId: 'completed' })], timeline: [timelineClip('clip-completed', 'completed')] })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: ['first'] });
  let running;
  do { await new Promise(resolve => setTimeout(resolve, 2)); running = (await f.call('/' + project.id)).data; } while (!running.run.currentPromptId);
  await assert.rejects(f.service.removeTake('env', project.id, takeBody(running, 'completed')), { statusCode: 409 });
  await f.restart(); let restored = (await f.call('/' + project.id)).data;
  assert.equal(restored.run.status, 'interrupted');
  await assert.rejects(f.service.removeTake('env', project.id, takeBody(restored, 'job-1')), { statusCode: 409 });
  f.records.get('job-1').status = 'running'; restored = (await f.call('/' + project.id)).data;
  await assert.rejects(f.service.removeTake('env', project.id, takeBody(restored, 'job-1')), { statusCode: 409 });
  f.records.set('job-1', doneJob('job-1')); restored = (await f.call('/' + project.id)).data;
  f.waitExport(signal => new Promise((resolve, reject) => { if (signal.aborted) reject(signal.reason); else signal.addEventListener('abort', () => reject(signal.reason), { once: true }); }));
  const exporting = (await f.call(`/${project.id}/export`, { revision: restored.revision })).data;
  await assert.rejects(f.service.removeTake('env', project.id, takeBody(exporting, 'completed')), { statusCode: 409 });
  assert.equal((await f.call('/' + project.id)).data.scenes[0].candidates.length, 2); assert.deepEqual(f.canceled, []);
});

test('planned and recorded continuation dependencies prevent orphaning their source take', async t => {
  const f = await fixture(t); f.records.set('source-take', doneJob('source-take'));
  let project = (await f.call('', { scenes: [scene('first', { importPromptId: 'source-take' }), scene('next', { continuation: { sceneId: 'first', candidateId: null } })] })).data;
  await assert.rejects(f.service.removeTake('env', project.id, takeBody(project, 'source-take')), /continuation/);
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: ['next'] }); project = await settled(f, project.id);
  project = await importTake(f, project, 'new-source', 'first');
  await assert.rejects(f.service.removeTake('env', project.id, takeBody(project, 'source-take')), /continuation/);
  await assert.rejects(f.service.removeTake('env', project.id, takeBody(project, 'new-source')), /continuation/);
  const scenes = structuredClone(project.scenes); scenes[1].continuation = null;
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, scenes })).data;
  await assert.rejects(f.service.removeTake('env', project.id, takeBody(project, 'source-take')), /generated take.*continuation source/);
  const dependentId = project.scenes[1].candidates[0].promptId;
  project = await f.service.removeTake('env', project.id, takeBody(project, dependentId, 'next'));
  project = await f.service.removeTake('env', project.id, takeBody(project, 'source-take'));
  assert.equal(project.scenes[0].selectedCandidateId, 'new-source'); assert.deepEqual(project.scenes[0].candidates.map(item => item.promptId), ['new-source']);
  assert.ok(f.records.has('source-take')); assert.ok(f.records.has(dependentId));
});

test('take numbers stay stable after removal, cannot be supplied by clients and never reuse a removed latest number', async t => {
  const f = await fixture(t); f.records.set('first-take', doneJob('first-take'));
  let project = (await f.call('', { scenes: [scene('first', { importPromptId: 'first-take' })] })).data;
  project = await importTake(f, project, 'second-take'); project = await importTake(f, project, 'third-take');
  assert.deepEqual(project.scenes[0].candidates.map(item => item.takeNumber), [1, 2, 3]); assert.equal(project.scenes[0].nextTakeNumber, undefined);
  project = await f.service.removeTake('env', project.id, takeBody(project, 'first-take'));
  assert.deepEqual(project.scenes[0].candidates.map(item => item.takeNumber), [2, 3]);
  project = await f.service.removeTake('env', project.id, takeBody(project, 'third-take'));
  const scenes = structuredClone(project.scenes); scenes[0].candidates[0].takeNumber = 99; scenes[0].nextTakeNumber = 1000;
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, scenes })).data;
  assert.equal(project.scenes[0].candidates[0].takeNumber, 2);
  await f.restart(); project = (await f.call('/' + project.id)).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: ['first'] }); project = await settled(f, project.id);
  assert.deepEqual(project.scenes[0].candidates.map(item => item.takeNumber), [2, 4]);
  for (const id of ['second-take', 'job-1']) project = await f.service.removeTake('env', project.id, takeBody(project, id));
  project = await importTake(f, project, 'after-empty'); assert.equal(project.scenes[0].candidates[0].takeNumber, 5);
});

test('legacy takes receive their existing order before removal and keep their labels across restart', async t => {
  const f = await fixture(t); f.records.set('legacy-first', doneJob('legacy-first'));
  let project = (await f.call('', { scenes: [scene('first', { importPromptId: 'legacy-first' })] })).data;
  project = await importTake(f, project, 'legacy-second');
  await f.service.close(); const file = join(f.directory, project.id + '.json'), legacy = JSON.parse(await readFile(file, 'utf8'));
  delete legacy.scenes[0].nextTakeNumber; legacy.scenes[0].candidates.forEach(item => { delete item.takeNumber; }); await writeFile(file, JSON.stringify(legacy));
  await f.restart(); project = (await f.call('/' + project.id)).data;
  assert.deepEqual(project.scenes[0].candidates.map(item => item.takeNumber), [1, 2]);
  project = await f.service.removeTake('env', project.id, takeBody(project, 'legacy-first'));
  await f.restart(); project = (await f.call('/' + project.id)).data;
  assert.equal(project.scenes[0].candidates[0].takeNumber, 2);
  project = await importTake(f, project, 'new-third'); assert.deepEqual(project.scenes[0].candidates.map(item => item.takeNumber), [2, 3]);
});

test('generated and imported bin clips never enter the edit timeline until explicitly inserted', async t => {
  const f = await fixture(t); f.records.set('existing', doneJob('existing'));
  f.assets.set('asset-video', { environmentId: 'env', info: { duration: 4, width: 1280, height: 720, fps: 30, filename: 'library.mp4', url: '/api/assets/asset-video/file', revision: 'asset-r1' } });
  let project = (await f.call('', { scenes: [scene('draft', { importPromptId: 'existing' })] })).data;
  assert.deepEqual(project.timeline, []); assert.deepEqual(project.clips, []);
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: ['draft'] }); project = await settled(f, project.id);
  assert.equal(project.scenes[0].candidates.length, 2); assert.deepEqual(project.timeline, []);
  const imported = { id: 'bin-asset', name: 'Library clip', source: { kind: 'asset', assetId: 'asset-video' }, sourceInfo: { url: 'file:///injected', duration: 900 } };
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, clips: [imported] })).data;
  assert.deepEqual(project.timeline, []); assert.equal(project.clips[0].sourceInfo.duration, 4); assert.equal(project.clips[0].sourceInfo.url, '/api/assets/asset-video/file');
  await assert.rejects(f.call(`/${project.id}/export`, { revision: project.revision }), /Insert at least one clip/);
  await f.restart(); const restored = (await f.call('/' + project.id)).data;
  assert.deepEqual(restored.clips, project.clips); assert.deepEqual(restored.timeline, []); assert.deepEqual([...f.service.referencedAssetIds()], ['asset-video']);
});

test('timeline instances independently duplicate, trim, reorder and remove without changing source takes', async t => {
  const f = await fixture(t); f.records.set('original', doneJob('original'));
  let project = (await f.call('', { scenes: [scene('draft', { importPromptId: 'original' })] })).data;
  const sourceTakes = structuredClone(project.scenes), before = structuredClone(f.records.get('original'));
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, timeline: [timelineClip('opening', 'original', { trimEnd: .7 }), timelineClip('closing', 'original', { trimStart: 1, trimEnd: 1.8 })] })).data;
  assert.equal(f.probes.length, 1, 'Duplicate references share trusted inspection, not client metadata');
  const reorder = [project.timeline[1], { ...project.timeline[0], trimEnd: .5, sourceInfo: { duration: 999, url: 'https://injected.invalid/' } }];
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, timeline: reorder })).data;
  assert.deepEqual(project.timeline.map(item => item.id), ['closing', 'opening']); assert.equal(project.timeline[1].sourceInfo.duration, 2); assert.equal(f.probes.length, 1);
  await f.call(`/${project.id}/export`, { revision: project.revision }); project = await settled(f, project.id);
  assert.deepEqual(f.exports.at(-1).clips, [
    { timelineId: 'closing', source: { kind: 'job', promptId: 'original', fileIndex: 0 }, trimStart: 1, trimEnd: 1.8 },
    { timelineId: 'opening', source: { kind: 'job', promptId: 'original', fileIndex: 0 }, trimStart: 0, trimEnd: .5 },
  ]);
  const exported = structuredClone(project.exports);
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, timeline: [] })).data;
  assert.deepEqual(project.scenes, sourceTakes); assert.deepEqual(f.records.get('original'), before); assert.deepEqual(project.exports, exported);
  await f.restart(); assert.deepEqual((await f.call('/' + project.id)).data.timeline, []); assert.deepEqual([...f.service.referencedPromptIds()], ['original']);
});

test('schema-one projects migrate selected completed scenes once in their saved order and retain every source record', async t => {
  const f = await fixture(t); for (const id of ['first-video', 'last-video', 'unselected']) f.records.set(id, doneJob(id));
  const created = (await f.call('', { scenes: [scene('first', { importPromptId: 'first-video', trimStart: .2, trimEnd: 1.2 }), scene('empty'), scene('last', { importPromptId: 'last-video', trimEnd: 1.7 })] })).data;
  await f.service.close(); const path = join(f.directory, created.id + '.json'), legacy = JSON.parse(await readFile(path, 'utf8'));
  legacy.schemaVersion = 1; delete legacy.timeline; delete legacy.clips;
  legacy.scenes[0].candidates.push(doneJob('unselected')); legacy.exports = [{ id: 'old-export', status: 'complete', clips: [{ sceneId: 'first', promptId: 'first-video', fileIndex: 0, trimStart: .2, trimEnd: 1.2 }] }];
  await writeFile(path, JSON.stringify(legacy)); await f.restart();
  let migrated = (await f.call('/' + created.id)).data;
  assert.equal(migrated.revision, legacy.revision + 1); assert.equal(migrated.scenes[0].candidates.length, 2); assert.deepEqual(migrated.exports, legacy.exports);
  assert.deepEqual(migrated.timeline.map(item => [item.name, item.source.promptId, item.trimStart, item.trimEnd]), [['first', 'first-video', .2, 1.2], ['last', 'last-video', 0, 1.7]]);
  assert.equal(f.probes.length, 0, 'Migration uses recorded sources without requiring a running Comfy or probing files');
  assert.equal(JSON.parse(await readFile(path, 'utf8')).schemaVersion, 2);
  const ids = migrated.timeline.map(item => item.id); await f.restart(); migrated = (await f.call('/' + created.id)).data;
  assert.deepEqual(migrated.timeline.map(item => item.id), ids); assert.equal(migrated.revision, legacy.revision + 1);
  migrated = (await f.call(`/${created.id}/save`, { revision: migrated.revision, timeline: [] })).data;
  await f.restart(); assert.deepEqual((await f.call('/' + created.id)).data.timeline, []); assert.deepEqual([...f.records.keys()], ['first-video', 'last-video', 'unselected']);
});

test('timeline saves validate opaque ownership, file type, IDs, completed state and real trim duration atomically', async t => {
  const f = await fixture(t); f.records.set('ready', doneJob('ready')); f.records.set('foreign', doneJob('foreign', { environmentId: 'other' })); f.records.set('running', doneJob('running', { status: 'running' })); f.records.set('still-image', doneJob('still-image', { files: [{ filename: 'image.png', mimeType: 'image/png' }] }));
  const project = (await f.call('', {})).data, save = timeline => f.call(`/${project.id}/save`, { revision: project.revision, timeline });
  for (const timeline of [
    [timelineClip('a', 'foreign')], [timelineClip('a', 'running')], [timelineClip('a', 'still-image')],
    [timelineClip('a', 'ready'), timelineClip('a', 'ready')], [timelineClip('../bad', 'ready')],
    [timelineClip('a', 'ready', { source: { kind: 'job', promptId: 'ready', fileIndex: 9 } })],
    [timelineClip('a', 'ready', { source: { kind: 'job', promptId: 'ready', fileIndex: 0, path: 'C:/unsafe.mp4' } })],
    [timelineClip('a', 'ready', { source: { kind: 'asset', assetId: 'missing' } })],
    [timelineClip('a', 'ready', { trimStart: 2 })], [timelineClip('a', 'ready', { trimEnd: 3 })],
  ]) await assert.rejects(save(timeline));
  const unchanged = (await f.call('/' + project.id)).data; assert.equal(unchanged.revision, project.revision); assert.deepEqual(unchanged.timeline, []);
  const saved = (await save([timelineClip('a', 'ready')])).data;
  await assert.rejects(save([]), { statusCode: 409 }); assert.equal((await f.call('/' + project.id)).data.revision, saved.revision);
  await assert.rejects(f.call(`/${project.id}/save`, { revision: saved.revision, timeline: [] }, 'POST', 'other'), { statusCode: 404 });
});

test('bin removal leaves timeline references intact and used takes require explicit timeline removal first', async t => {
  const f = await fixture(t); f.records.set('take', doneJob('take'));
  let project = (await f.call('', { scenes: [scene('draft', { importPromptId: 'take' })], clips: [{ id: 'bin-take', name: 'Saved take', source: { kind: 'job', promptId: 'take', fileIndex: 0 } }], timeline: [timelineClip('instance', 'take')] })).data;
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, clips: [] })).data;
  assert.equal(project.timeline.length, 1); assert.deepEqual(project.clips, []);
  await assert.rejects(f.service.removeTake('env', project.id, takeBody(project, 'take')), /used in the timeline/);
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, timeline: [] })).data;
  project = await f.service.removeTake('env', project.id, takeBody(project, 'take'));
  assert.deepEqual(project.scenes[0].candidates, []); assert.ok(f.records.has('take')); assert.deepEqual(f.canceled, []);
});

test('timeline asset continuation and export pin the recorded source revision and independent trims', async t => {
  const f = await fixture(t), source = { kind: 'asset', assetId: 'video-asset' };
  f.assets.set(source.assetId, { environmentId: 'env', info: { duration: 6, width: 640, height: 384, fps: 25, filename: 'reference.mp4', url: '/api/assets/video-asset/file?revision=v1', revision: 'asset-v1' } });
  let project = (await f.call('', { scenes: [scene('draft', { continuation: { timelineId: 'clip' } })], timeline: [{ id: 'clip', name: 'Reference', source, trimStart: .25, trimEnd: 1.5 }] })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: ['draft'] }); project = await settled(f, project.id);
  assert.equal(project.run.status, 'complete'); assert.equal(project.timeline.length, 1); assert.deepEqual(f.frames[0].source, source); assert.equal(f.frames[0].sourceRevision, 'asset-v1'); assert.equal(f.frames[0].time, 1.5 - 1 / 25);
  const dependency = structuredClone(project.scenes[0].candidates[0].continuation);
  assert.deepEqual(dependency, { timelineId: 'clip', source, trimStart: .25, trimEnd: 1.5, sourceRevision: 'asset-v1' });
  assert.equal(project.scenes[0].staleContinuation, false); assert.equal(f.submissions[0].sourceId, 'frame-source');
  await f.call(`/${project.id}/export`, { revision: project.revision }); project = await settled(f, project.id);
  assert.deepEqual(f.exports.at(-1).clips, [{ timelineId: 'clip', source, trimStart: .25, trimEnd: 1.5, sourceRevision: 'asset-v1' }]);
  const changed = [{ ...project.timeline[0], trimEnd: 1.8 }];
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, timeline: changed })).data;
  assert.equal(project.scenes[0].staleContinuation, true); assert.deepEqual(project.scenes[0].candidates[0].continuation, dependency);
  await assert.rejects(f.call(`/${project.id}/save`, { revision: project.revision, timeline: [] }), /continuation/);
  const scenes = structuredClone(project.scenes); scenes[0].continuation = null;
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, scenes, timeline: [] })).data;
  assert.deepEqual(project.timeline, []); assert.deepEqual(project.scenes[0].candidates[0].continuation, dependency); assert.deepEqual([...f.service.referencedAssetIds()], ['video-asset']);
});

test('active generation protects both the imported bin and edit timeline from concurrent mutations', async t => {
  const f = await fixture(t); f.setAuto(false); f.records.set('saved', doneJob('saved'));
  const project = (await f.call('', { draft, timeline: [timelineClip('existing', 'saved')] })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: [project.scenes[0].id] });
  while (!f.submissions.length) await new Promise(resolve => setTimeout(resolve, 2));
  const current = (await f.call('/' + project.id)).data;
  for (const body of [{ timeline: [] }, { clips: [] }, { clipNames: [] }, { hiddenJobIds: [] }]) await assert.rejects(f.call(`/${project.id}/save`, { revision: current.revision, ...body }), { statusCode: 409 });
  assert.equal((await f.call('/' + project.id)).data.timeline[0].id, 'existing');
});

test('explicit reimport refreshes only its bin item while old and new timeline revisions coexist', async t => {
  const f = await fixture(t), source = { kind: 'asset', assetId: 'changing-video' };
  const info = revision => ({ duration: 4, width: 640, height: 384, fps: 24, filename: 'changed.mp4', url: '/api/video/file?revision=' + revision, revision });
  f.assets.set(source.assetId, { environmentId: 'env', info: info('v1') });
  let project = (await f.call('', { clips: [{ id: 'bin', name: 'Versioned clip', source }] })).data;
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, timeline: [{ id: 'old', name: 'Original placement', source, sourceInfo: project.clips[0].sourceInfo }] })).data;
  assert.equal(f.probes.length, 1);
  f.assets.get(source.assetId).info = info('v2');
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, clips: [{ ...project.clips[0], refreshSource: true }] })).data;
  assert.equal(project.clips[0].sourceInfo.revision, 'v2'); assert.equal(project.clips[0].refreshSource, undefined); assert.equal(project.timeline[0].sourceInfo.revision, 'v1'); assert.equal(f.probes.length, 2);
  const mixed = [...project.timeline, { id: 'new', name: 'Current placement', source, sourceInfo: project.clips[0].sourceInfo }, { ...project.timeline[0], id: 'copy-old' }];
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, timeline: mixed })).data;
  assert.deepEqual(project.timeline.map(item => item.sourceInfo.revision), ['v1', 'v2', 'v1']); assert.equal(f.probes.length, 2);
  await f.call(`/${project.id}/export`, { revision: project.revision }); project = await settled(f, project.id);
  assert.deepEqual(f.exports.at(-1).clips.map(item => item.sourceRevision), ['v1', 'v2', 'v1']);
  await f.restart(); const restored = (await f.call('/' + project.id)).data;
  assert.deepEqual(restored.timeline.map(item => item.sourceInfo.revision), ['v1', 'v2', 'v1']); assert.equal(restored.clips[0].sourceInfo.revision, 'v2');
  await assert.rejects(f.call(`/${project.id}/save`, { revision: restored.revision, timeline: [{ id: 'untrusted-version', source, sourceInfo: info('injected-revision') }] }), { statusCode: 409 });
});

test('new import of an already recorded asset probes the current revision and a failed explicit refresh preserves prior pins', async t => {
  const f = await fixture(t), source = { kind: 'asset', assetId: 'asset' }, info = { duration: 4, width: 640, height: 384, fps: 24, filename: 'asset.mp4', url: '/api/asset', revision: 'v1' };
  f.assets.set('asset', { environmentId: 'env', info });
  let project = (await f.call('', { clips: [{ id: 'first-import', source }] })).data;
  f.assets.get('asset').info.revision = 'v2';
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, clips: [...project.clips, { id: 'new-import', source }] })).data;
  assert.deepEqual(project.clips.map(item => item.sourceInfo.revision), ['v1', 'v2']);
  f.assets.delete('asset');
  await assert.rejects(f.call(`/${project.id}/save`, { revision: project.revision, clips: [{ ...project.clips[0], refreshSource: true }, project.clips[1]] }), { statusCode: 404 });
  const preserved = (await f.call('/' + project.id)).data;
  assert.equal(preserved.revision, project.revision); assert.deepEqual(preserved.clips, project.clips);
});

test('project clip names persist across every placement without rewriting candidates or historical exports', async t => {
  const f = await fixture(t), source = { kind: 'job', promptId: 'take', fileIndex: 0 };
  f.records.set('take', doneJob('take', { name: 'Original generation label' }));
  let project = (await f.call('', { scenes: [scene('plan', { importPromptId: 'take' })], clips: [{ id: 'bin', name: 'Bin name', source }], timeline: [timelineClip('first', 'take'), timelineClip('second', 'take', { trimStart: .5 })] })).data;
  await f.call(`/${project.id}/export`, { revision: project.revision }); project = await settled(f, project.id);
  const candidates = structuredClone(project.scenes[0].candidates), exports = structuredClone(project.exports), probes = f.probes.length;
  f.records.delete('take'); // A presentation rename needs neither the job service nor its media again.
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, clipNames: [{ source, name: '  Boat at dusk  ' }] })).data;
  assert.deepEqual(project.clipNames, [{ source, name: 'Boat at dusk' }]);
  assert.deepEqual([...project.clips, ...project.timeline].map(item => item.name), ['Boat at dusk', 'Boat at dusk', 'Boat at dusk']);
  assert.deepEqual(project.scenes[0].candidates, candidates); assert.deepEqual(project.exports, exports); assert.equal(f.probes.length, probes);
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, name: 'Retitled project', timeline: project.timeline.map(item => ({ ...item, name: 'Stale client title' })) })).data;
  assert.equal(project.timeline[0].name, 'Boat at dusk'); assert.equal(project.clipNames.length, 1);
  await f.restart(); const restored = (await f.call('/' + project.id)).data;
  assert.deepEqual(restored.clipNames, project.clipNames); assert.deepEqual(restored.scenes[0].candidates, candidates); assert.deepEqual(restored.exports, exports);
  const cleared = (await f.call(`/${project.id}/save`, { revision: restored.revision, clipNames: [] })).data;
  assert.deepEqual(cleared.clipNames, []); assert.equal(cleared.timeline.length, 2);
});

test('asset names span pinned source versions while import timestamps remain server owned and stable', async t => {
  const f = await fixture(t), source = { kind: 'asset', assetId: 'asset' };
  f.assets.set('asset', { environmentId: 'env', info: { duration: 3, filename: 'asset.mp4', revision: 'v1', url: '/api/asset?v1' } });
  let project = (await f.call('', { clips: [{ id: 'bin', name: 'Old bin title', source, addedAt: '1900-01-01T00:00:00.000Z' }], clipNames: [{ source, name: 'Opening shot' }] })).data;
  const addedAt = project.clips[0].addedAt; assert.ok(Number.isFinite(Date.parse(addedAt))); assert.notEqual(addedAt, '1900-01-01T00:00:00.000Z');
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, timeline: [{ id: 'old-version', source, sourceInfo: project.clips[0].sourceInfo }] })).data;
  f.assets.get('asset').info = { ...f.assets.get('asset').info, revision: 'v2', url: '/api/asset?v2' };
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, clips: [{ ...project.clips[0], name: 'New file title', addedAt: 'forged', refreshSource: true }] })).data;
  assert.equal(project.clips[0].addedAt, addedAt); assert.equal(project.clips[0].sourceInfo.revision, 'v2'); assert.equal(project.timeline[0].sourceInfo.revision, 'v1');
  assert.equal(project.clips[0].name, 'Opening shot'); assert.equal(project.timeline[0].name, 'Opening shot');
  const another = (await f.call('', { clips: [{ id: 'separate', name: 'Separate project title', source }] })).data;
  assert.deepEqual(another.clipNames, []); assert.equal(another.clips[0].name, 'Separate project title');
  f.assets.delete('asset'); const probes = f.probes.length;
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, clipNames: [{ source, name: 'Renamed while offline' }] })).data;
  assert.equal(f.probes.length, probes); assert.equal(project.timeline[0].name, 'Renamed while offline');
  await f.restart(); assert.equal((await f.call('/' + project.id)).data.clips[0].addedAt, addedAt);
});

test('failed video jobs can have project labels without output files or changed generation provenance', async t => {
  const failed = doneJob('failed-take', { name: 'Failed generation', status: 'failed', files: [], error: 'Test failure' });
  const f = await fixture(t, { async generate() { return { job: structuredClone(failed), settings: draft }; } });
  let project = (await f.call('', { draft })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: [project.scenes[0].id] }); project = await settled(f, project.id);
  const candidate = structuredClone(project.scenes[0].candidates[0]);
  f.records.set('canceled-history', doneJob('canceled-history', { status: 'canceled', files: [] }));
  const names = ['failed-take', 'canceled-history'].map(promptId => ({ source: { kind: 'job', promptId, fileIndex: 0 }, name: 'Retry ' + promptId }));
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, clipNames: names })).data;
  assert.deepEqual(project.scenes[0].candidates[0], candidate); assert.deepEqual(project.clipNames, names); assert.equal(f.probes.length, 0);
  assert.ok(f.service.referencedPromptIds('env').has('canceled-history'));
  f.records.clear(); await f.restart(); assert.deepEqual((await f.call('/' + project.id)).data.clipNames, names);
});

test('clip naming validates bounded source identities and environment ownership atomically', async t => {
  const f = await fixture(t); let project = (await f.call('', {})).data;
  const source = { kind: 'job', promptId: 'owned', fileIndex: 0 };
  f.records.set('owned', doneJob('owned')); f.records.set('foreign', doneJob('foreign', { environmentId: 'other' })); f.records.set('image-job', doneJob('image-job', { origin: 'composer-image' }));
  const save = clipNames => f.call(`/${project.id}/save`, { revision: project.revision, clipNames });
  for (const value of [null, {}, [{ source, name: '' }], [{ source, name: ' '.repeat(10) }], [{ source, name: 'a'.repeat(161) }], [{ source, name: 'line\nbreak' }], [{ source, name: 'x', url: '/fake' }], [{ source: { ...source, fileIndex: 4097 }, name: 'x' }], [{ source: { ...source, path: 'C:/outside.mp4' }, name: 'x' }], [{ source, name: 'a' }, { source: { fileIndex: 0, promptId: 'owned', kind: 'job' }, name: 'b' }], Array.from({ length: 1001 }, (_, i) => ({ source: { kind: 'job', promptId: 'take-' + i, fileIndex: 0 }, name: 'x' }))]) {
    await assert.rejects(save(value), { statusCode: 400 });
  }
  await assert.rejects(save([{ source: { ...source, promptId: 'foreign' }, name: 'Other environment' }]), { statusCode: 404 });
  await assert.rejects(save([{ source: { ...source, promptId: 'image-job' }, name: 'Wrong origin' }]), { statusCode: 409 });
  await assert.rejects(save([{ source: { kind: 'asset', assetId: 'unregistered' }, name: 'Unknown' }]), { statusCode: 404 });
  assert.equal((await f.call('/' + project.id)).data.revision, 1); assert.deepEqual((await f.call('/' + project.id)).data.clipNames, []);
  f.assets.set('registered', { environmentId: 'env', info: { duration: 3, filename: 'registered.mp4' } });
  project = (await save([{ source, name: 'Owned video' }, { source: { kind: 'asset', assetId: 'registered' }, name: 'Registered asset' }])).data;
  assert.equal(project.clipNames.length, 2); assert.equal(project.clips.length, 0); assert.equal(project.timeline.length, 0);
  await assert.rejects(f.call(`/${project.id}/save`, { revision: 1, clipNames: [] }), { statusCode: 409 });
  await assert.rejects(f.call(`/${project.id}/save`, { revision: project.revision, clipNames: [] }, 'POST', 'other'), { statusCode: 404 });
});

test('new job labels require matching owned video identity even when the job adapter returns an unrelated record', async t => {
  let returned = doneJob('other-id');
  const f = await fixture(t, { async getJob() { return returned; } }), project = (await f.call('', {})).data;
  const body = { revision: 1, clipNames: [{ source: { kind: 'job', promptId: 'requested', fileIndex: 0 }, name: 'New name' }] };
  await assert.rejects(f.call(`/${project.id}/save`, body), { statusCode: 409 });
  returned = { ...doneJob('requested'), origin: undefined }; await assert.rejects(f.call(`/${project.id}/save`, body), { statusCode: 409 });
  returned = { ...doneJob('requested'), environmentId: undefined }; await assert.rejects(f.call(`/${project.id}/save`, body), { statusCode: 409 });
  assert.deepEqual((await f.call('/' + project.id)).data.clipNames, []);
});

test('older projects default to no clip aliases and invalid saved name metadata is preserved and rejected', async t => {
  const f = await fixture(t), project = (await f.call('', {})).data, path = join(f.directory, project.id + '.json');
  await f.service.close(); const saved = JSON.parse(await readFile(path, 'utf8')); delete saved.clipNames;
  await writeFile(path, JSON.stringify(saved)); await f.restart(); assert.deepEqual((await f.call('/' + project.id)).data.clipNames, []);
  await f.service.close(); const invalid = JSON.stringify({ ...saved, clipNames: [{ source: { kind: 'asset', assetId: '../bad' }, name: 'Bad stored reference' }] });
  await writeFile(path, invalid); await assert.rejects(f.restart(), { statusCode: 503 }); assert.equal(await readFile(path, 'utf8'), invalid);
});

test('terminal history clips can be hidden durably in one project without changing source jobs, names or media', async t => {
  const f = await fixture(t), source = { kind: 'job', promptId: 'failed-history', fileIndex: 0 };
  for (const status of ['complete', 'failed', 'canceled', 'interrupted']) f.records.set(status + '-history', doneJob(status + '-history', { status, files: status === 'complete' ? doneJob('complete-history').files : [] }));
  const original = structuredClone([...f.records]), mediaPath = join(f.directory, 'original-video.mp4'); await writeFile(mediaPath, 'preserved fixture video');
  let project = (await f.call('', { clipNames: [{ source, name: 'Retry later' }], hiddenJobIds: ['failed-history'] })).data;
  const other = (await f.call('', {})).data;
  assert.deepEqual(project.hiddenJobIds, ['failed-history']); assert.deepEqual(other.hiddenJobIds, []);
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, hiddenJobIds: [...f.records.keys()] })).data;
  assert.deepEqual(project.hiddenJobIds, [...f.records.keys()]); assert.deepEqual([...f.records], original); assert.equal(f.probes.length, 0); assert.deepEqual(f.canceled, []);
  const snapshot = structuredClone(project); f.records.clear(); // Simulate global history pruning while the project stays available.
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, name: 'Hidden clip project' })).data;
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, hiddenJobIds: project.hiddenJobIds })).data;
  assert.deepEqual(project.clipNames, snapshot.clipNames); assert.deepEqual(project.hiddenJobIds, snapshot.hiddenJobIds);
  await f.restart(); const restored = (await f.call('/' + project.id)).data;
  assert.deepEqual(restored.hiddenJobIds, snapshot.hiddenJobIds); assert.deepEqual((await f.call('/' + other.id)).data.hiddenJobIds, []);
  assert.equal(await readFile(mediaPath, 'utf8'), 'preserved fixture video');
  project = (await f.call(`/${project.id}/save`, { revision: restored.revision, hiddenJobIds: [] })).data;
  assert.deepEqual(project.hiddenJobIds, []); assert.deepEqual(project.clipNames, snapshot.clipNames);
});

test('removed project takes stay excluded from history fallback while another project retains its candidate', async t => {
  const f = await fixture(t); f.records.set('shared', doneJob('shared', { name: 'Immutable shared job' }));
  let project = (await f.call('', { scenes: [scene('first', { importPromptId: 'shared' })], clipNames: [{ source: { kind: 'job', promptId: 'shared', fileIndex: 0 }, name: 'Project alias' }] })).data;
  const other = (await f.call('', { scenes: [scene('other', { importPromptId: 'shared' })] })).data;
  const original = structuredClone(f.records.get('shared')), aliases = structuredClone(project.clipNames);
  project = await f.service.removeTake('env', project.id, takeBody(project, 'shared'));
  assert.deepEqual(project.hiddenJobIds, ['shared']); assert.equal(project.scenes[0].candidates.length, 0); assert.deepEqual(f.records.get('shared'), original); assert.deepEqual(project.clipNames, aliases);
  assert.deepEqual((await f.call('/' + other.id)).data.hiddenJobIds, []); assert.equal((await f.call('/' + other.id)).data.scenes[0].candidates[0].promptId, 'shared');
  await f.restart(); const restored = (await f.call('/' + project.id)).data;
  assert.deepEqual(restored.hiddenJobIds, ['shared']); assert.equal(restored.scenes[0].candidates.length, 0);
  const reimported = (await f.call(`/${project.id}/save`, { revision: restored.revision, scenes: [scene('first', { importPromptId: 'shared' })] })).data;
  assert.equal(reimported.scenes[0].candidates[0].promptId, 'shared'); assert.deepEqual(reimported.hiddenJobIds, ['shared']); // Hidden only affects the history fallback, not explicit candidates.
  const removedAgain = await f.service.removeTake('env', project.id, takeBody(reimported, 'shared'));
  assert.deepEqual(removedAgain.hiddenJobIds, ['shared']);
});

test('history hiding rejects invalid lists, active jobs and foreign identities with revision-safe atomic errors', async t => {
  const f = await fixture(t), project = (await f.call('', {})).data;
  for (const status of ['queued', 'running', 'unexpected']) f.records.set(status, doneJob(status, { status }));
  f.records.set('valid', doneJob('valid', { status: 'failed', files: [] }));
  f.records.set('foreign', doneJob('foreign', { environmentId: 'other' })); f.records.set('image', doneJob('image', { origin: 'composer-image' }));
  const save = hiddenJobIds => f.call(`/${project.id}/save`, { revision: project.revision, name: 'Must not commit on failure', hiddenJobIds });
  for (const value of [null, {}, [null], [''], ['../bad'], ['x', 'x'], Array.from({ length: 2001 }, (_, i) => 'job-' + i)]) await assert.rejects(save(value), { statusCode: 400 });
  for (const id of ['queued', 'running', 'unexpected', 'image']) await assert.rejects(save(['valid', id]), { statusCode: 409 });
  for (const id of ['foreign', 'missing']) await assert.rejects(save(['valid', id]), { statusCode: 404 });
  const unchanged = (await f.call('/' + project.id)).data; assert.equal(unchanged.revision, 1); assert.equal(unchanged.name, project.name); assert.deepEqual(unchanged.hiddenJobIds, []);
  const saved = (await save(['valid'])).data;
  await assert.rejects(f.call(`/${project.id}/save`, { revision: 1, hiddenJobIds: [] }), { statusCode: 409 });
  await assert.rejects(f.call(`/${project.id}/save`, { revision: saved.revision, hiddenJobIds: [] }, 'POST', 'other'), { statusCode: 404 });
});

test('hiding a new history job verifies the exact returned ID and explicit video environment ownership', async t => {
  let job = doneJob('different'); const f = await fixture(t, { async getJob() { return job; } }), project = (await f.call('', {})).data;
  const body = { revision: 1, hiddenJobIds: ['requested'] };
  await assert.rejects(f.call(`/${project.id}/save`, body), { statusCode: 409 });
  job = { ...doneJob('requested'), origin: undefined }; await assert.rejects(f.call(`/${project.id}/save`, body), { statusCode: 409 });
  job = { ...doneJob('requested'), environmentId: undefined }; await assert.rejects(f.call(`/${project.id}/save`, body), { statusCode: 409 });
  assert.deepEqual((await f.call('/' + project.id)).data.hiddenJobIds, []);
});

test('take dependency guards and hidden history bounds cannot partially remove a saved candidate', async t => {
  const f = await fixture(t); f.records.set('take', doneJob('take'));
  let project = (await f.call('', { scenes: [scene('first', { importPromptId: 'take' })], timeline: [timelineClip('used', 'take')] })).data;
  await assert.rejects(f.service.removeTake('env', project.id, takeBody(project, 'take')), /used in the timeline/);
  assert.deepEqual((await f.call('/' + project.id)).data.hiddenJobIds, []);
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, timeline: [] })).data;
  const path = join(f.directory, project.id + '.json'); await f.service.close();
  const stored = JSON.parse(await readFile(path, 'utf8')); stored.hiddenJobIds = Array.from({ length: 2000 }, (_, i) => 'old-hidden-' + i); await writeFile(path, JSON.stringify(stored));
  await f.restart(); project = (await f.call('/' + project.id)).data;
  await assert.rejects(f.service.removeTake('env', project.id, takeBody(project, 'take')), { statusCode: 409 });
  const unchanged = (await f.call('/' + project.id)).data;
  assert.equal(unchanged.revision, project.revision); assert.equal(unchanged.scenes[0].candidates.length, 1); assert.deepEqual(unchanged.hiddenJobIds, project.hiddenJobIds);
});

test('legacy projects default to visible history and malformed stored hiding metadata is never silently repaired', async t => {
  const f = await fixture(t), project = (await f.call('', {})).data, path = join(f.directory, project.id + '.json');
  await f.service.close(); const stored = JSON.parse(await readFile(path, 'utf8')); delete stored.hiddenJobIds;
  await writeFile(path, JSON.stringify(stored)); await f.restart(); assert.deepEqual((await f.call('/' + project.id)).data.hiddenJobIds, []);
  await f.service.close(); const invalid = JSON.stringify({ ...stored, hiddenJobIds: ['duplicate', 'duplicate'] });
  await writeFile(path, invalid); await assert.rejects(f.restart(), { statusCode: 503 }); assert.equal(await readFile(path, 'utf8'), invalid);
});
