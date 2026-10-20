import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir, symlink, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createComfyVideoProjects } from '../backend/comfy-video-projects.mjs';
import { createHash } from 'node:crypto';

const draft = { recipeId: 'ltx23', prompt: 'A paper boat on a pond', width: 640, height: 384, frames: 49, fps: 24, seed: 3, models: { primary: 'ltx.safetensors' }, output: { embedWorkflow: true } };
const scene = (id, more = {}) => ({ id, name: id, settings: structuredClone(draft), random: false, selectedCandidateId: null, trimStart: 0, trimEnd: null, ...more });
const timelineClip = (id, promptId, more = {}) => ({ id, name: id, source: { kind: 'job', promptId, fileIndex: 0 }, trimStart: 0, trimEnd: null, ...more });
const doneJob = (id, more = {}) => ({ promptId: id, environmentId: 'env', origin: 'composer-video', status: 'complete', outputsFinalized: true, settings: structuredClone(draft), files: [{ filename: id + '.mp4', mimeType: 'video/mp4', url: '/api/comfy/file/' + id }], ...more });
const audioRevision = 'a'.repeat(64), nextAudioRevision = 'b'.repeat(64);
const audioInfo = (patch = {}) => ({ duration: 10, filename: 'soundtrack.wav', mimeType: 'audio/wav', url: '/api/audio/soundtrack', revision: audioRevision, ...patch });

async function fixture(t, overrides = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-video-projects-')), records = new Map(), assets = new Map(), audioAssets = new Map(), audioProbes = [], probes = [], submissions = [], frames = [], exports = [], canceled = [];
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
      async probeAudio(env, value) {
        audioProbes.push(structuredClone(value));
        const asset = audioAssets.get(value.source.assetId || value.source.uploadId);
        if (!asset || asset.environmentId !== env) throw Object.assign(new Error('Audio source unavailable'), { statusCode: 404 });
        if (value.sourceRevision && value.sourceRevision !== asset.info.revision) throw Object.assign(new Error('Audio source changed'), { statusCode: 409 });
        return structuredClone(asset.info);
      },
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
      async export(env, value) { exports.push(value); if (mediaWait) await mediaWait(value.signal, value); return { id: value.exportId, url: '/api/comfy/export/' + value.exportId, duration: 2, width: value.width || 640, height: value.height || 384, fps: value.fps || 24 }; },
    }, ...overrides,
  };
  let service = await createComfyVideoProjects(options);
  t.after(async () => { await service.close(); assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); });
  const call = (path = '', body, method = body ? 'POST' : 'GET', env = 'env') => service.handle({ path: `/api/comfy/environments/${env}/video/projects${path}`, method, body });
  return { get service() { return service; }, call, records, assets, audioAssets, audioProbes, probes, submissions, frames, exports, canceled, directory,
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

test('H3 decoding selection and exact decoder survive save and reopen while earlier takes retain their generation settings', async t => {
  const f = await fixture(t), lite = { ...structuredClone(draft), recipeId: 'minimax-h3', decodingProfileId: 'lightvae-lite-int8',
    models: { primary: 'H3/minimax_h3_fl2va_pruned_int8_convrot.safetensors', vae: 'H3/minimax_h3_video_vae_int8_convrot.safetensors',
      videoDecoder: 'LightVAE/lightvae-lite-h3-decoder-int8-convrot.safetensors' } };
  let project = (await f.call('', { name: 'Fast reconstruction work', draft: lite, random: false, saveKind: 'manual' })).data;
  assert.deepEqual(project.scenes[0].settings, lite);
  lite.models.videoDecoder = 'a later client edit.safetensors';
  assert.equal((await f.call('/' + project.id)).data.scenes[0].settings.models.videoDecoder, 'LightVAE/lightvae-lite-h3-decoder-int8-convrot.safetensors');
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: [project.scenes[0].id] });
  project = await settled(f, project.id);
  const generated = structuredClone(project.scenes[0].candidates[0].settings);
  assert.equal(generated.decodingProfileId, 'lightvae-lite-int8');
  assert.equal(generated.models.videoDecoder, 'LightVAE/lightvae-lite-h3-decoder-int8-convrot.safetensors');
  const scenes = structuredClone(project.scenes);
  scenes[0].settings.decodingProfileId = 'standard'; delete scenes[0].settings.models.videoDecoder;
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, scenes, saveKind: 'manual' })).data;
  await f.restart();
  const reopened = (await f.call('/' + project.id)).data;
  assert.equal(reopened.scenes[0].settings.decodingProfileId, 'standard');
  assert.deepEqual(reopened.scenes[0].candidates[0].settings, generated, 'Changing the current work must not rewrite its generated take.');
  const reused = (await f.call('', { name: 'Reused fast reconstruction result', draft: reopened.scenes[0].candidates[0].settings, random: false })).data;
  await f.restart();
  assert.deepEqual((await f.call('/' + reused.id)).data.scenes[0].settings, generated);
  const legacy = (await f.call('', { draft })).data;
  assert.deepEqual(legacy.scenes[0].settings, draft, 'Older works without a decoding profile keep their saved settings.');
  await assert.rejects(f.call('', { draft: { ...draft, decodingProfileId: 'unknown-decoder' } }), { statusCode: 400 });
});

test('shared saved work metadata lists every owner once and excludes deleted work by default without rewriting files', async t => {
  const f = await fixture(t);
  const first = (await f.call('', { name: 'Manual owner one', draft, saveKind: 'manual' })).data;
  const second = (await f.call('', { name: 'Manual owner two', draft, saveKind: 'manual' }, 'POST', 'other')).data;
  const removed = (await f.call('', { name: 'Deleted work', draft })).data;
  await f.call(`/${removed.id}/delete`, { revision: removed.revision });
  const files = await readdir(f.directory), before = await Promise.all(files.map(file => readFile(join(f.directory, file), 'utf8')));
  const shared = (await f.service.handle({ method: 'GET', path: '/api/comfy/video/projects' })).data;
  assert.deepEqual(new Set(shared.items.map(item => item.id)), new Set([first.id, second.id]));
  assert.deepEqual(new Set(shared.items.map(item => item.environmentId)), new Set(['env', 'other']));
  assert.ok(shared.items.every(item => item.environmentRegistered && item.saveKind === 'manual'));
  assert.ok(shared.items.every(item => !('scenes' in item) && !('settings' in item)), 'The shared endpoint returns saved work metadata, not authored content.');
  assert.deepEqual(shared.items.map(item => item.updatedAt), shared.items.map(item => item.updatedAt).sort().reverse());
  const all = (await f.service.handle({ method: 'GET', path: '/api/comfy/video/projects', query: new URLSearchParams({ includeDeleted: 'true' }) })).data;
  assert.equal(all.items.length, 3); assert.ok(all.items.find(item => item.id === removed.id).deletedAt);
  assert.deepEqual((await f.call()).data.items.map(item => item.id), [first.id]);
  assert.deepEqual((await f.call('', undefined, 'GET', 'other')).data.items.map(item => item.id), [second.id]);
  assert.deepEqual(await Promise.all(files.map(file => readFile(join(f.directory, file), 'utf8'))), before);
  assert.equal(f.submissions.length, 0);
});

test('saved Video work descriptions project only the first authored scene and cannot mutate its settings or load media',async t=>{
  const f=await fixture(t),settings={...structuredClone(draft),mode:'image',prompt:'First scene: '+ 'detailed action '.repeat(250),models:{primary:'LTX/ltx-2.3-dev.safetensors',textEncoder:'private-encoder.safetensors'},sourceId:'private-reference'};
  const project=(await f.call('',{name:'Same title',draft:settings})).data;
  const listed=(await f.service.listAll()).items.find(item=>item.id===project.id),summary=listed.workSummary;
  assert.equal(summary.recipeId,'ltx23');assert.equal(summary.mode,'image');assert.equal(summary.prompt,settings.prompt.slice(0,2000));
  assert.deepEqual(summary.models,{primary:settings.models.primary});assert.equal(summary.width,settings.width);assert.equal(summary.frames,settings.frames);assert.equal(summary.fps,settings.fps);
  assert.equal(summary.sourceId,undefined);assert.equal(summary.models.textEncoder,undefined);assert.equal(listed.scenes,undefined);
  summary.prompt='Changed only in caller';summary.models.primary='changed.safetensors';
  const reopened=(await f.call('/'+project.id)).data;assert.deepEqual(reopened.scenes[0].settings,settings);
  assert.equal(f.probes.length,0);assert.equal(f.submissions.length,0);assert.equal(f.exports.length,0);
});

test('shared saved work metadata retains an unregistered owner identity and marks it without losing the work', async t => {
  const registered = new Set(['env', 'other']);
  const f = await fixture(t, { getEnvironment(id) { if (!registered.has(id)) throw Object.assign(new Error('Unknown environment'), { statusCode: 404 }); return { id }; } });
  const project = (await f.call('', { name: 'Saved before unregistering', draft }, 'POST', 'other')).data;
  registered.delete('other');
  const result = await f.service.listAll();
  assert.equal(result.items.length, 1); assert.equal(result.items[0].id, project.id);
  assert.equal(result.items[0].environmentId, 'other'); assert.equal(result.items[0].environmentRegistered, false);
  assert.equal((await f.service.list('other')).items[0].id, project.id);
  await assert.rejects(f.call('/' + project.id), { statusCode: 404 });
});

test('shared saved work routing is GET-only and never weakens owner-specific operations', async t => {
  const f = await fixture(t), project = (await f.call('', { name: 'Owned work', draft })).data;
  for (const method of ['POST', 'PUT', 'DELETE', 'HEAD']) await assert.rejects(f.service.handle({ method, path: '/api/comfy/video/projects', body: { environmentId: 'other', id: project.id } }), { statusCode: 405 });
  for (const query of [new URLSearchParams({ environmentId: 'other' }), { includeDeleted: 'all' }, new URLSearchParams('includeDeleted=true&includeDeleted=false'), { projectId: project.id }]) {
    await assert.rejects(f.service.handle({ method: 'GET', path: '/api/comfy/video/projects', query }), { statusCode: 400 });
  }
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/comfy/video/projects/' + project.id }), null);
  await assert.rejects(f.call('/' + project.id, undefined, 'GET', 'other'), { statusCode: 404 });
  await assert.rejects(f.call('/' + project.id + '/save', { revision: project.revision, name: 'Not the owner', scenes: project.scenes }, 'POST', 'other'), { statusCode: 404 });
  assert.equal((await f.call('/' + project.id)).data.name, 'Owned work');
});

test('music video workspace markers are internal, scoped, hidden from ordinary work lists and durable', async t => {
  const f = await fixture(t);
  const musicVideo = { workId: 'music_work_1', source: { assetId: 'song_1', duration: 12, revision: audioRevision,
    lyrics: 'The original recorded lyrics', style: 'Warm acoustic pop', settings: { recipeId: 'ace-step-1.5', seed: 72 } },
    visualDirection: 'Bright moving scenes', scenes: [{ id: 'mv_scene', start: 0, duration: 12, prompt: 'A bright action.' }] };
  const ordinary = (await f.call('', { name: 'Ordinary composer work', draft, workspace: 'music-video', musicVideo })).data;
  assert.equal(ordinary.workspace, undefined); assert.equal(ordinary.musicVideo, undefined);
  const privateWork = await f.service.createMusicVideo('env', { name: 'Full song music video', scenes: [scene('mv_scene')] }, musicVideo);
  assert.equal(privateWork.workspace, 'music-video'); assert.deepEqual(privateWork.musicVideo, musicVideo);
  assert.deepEqual((await f.service.list('env')).items.map(item => item.id), [ordinary.id]);
  assert.deepEqual((await f.service.listAll()).items.map(item => item.id), [ordinary.id]);
  assert.deepEqual((await f.service.handle({ method: 'GET', path: '/api/comfy/video/projects', query: { includeDeleted: 'true' } })).data.items.map(item => item.id), [ordinary.id]);
  const attempted = (await f.call(`/${privateWork.id}/save`, { revision: privateWork.revision, workspace: undefined, musicVideo: { workId: 'another_work' } })).data;
  assert.equal(attempted.musicVideo.workId, 'music_work_1'); assert.equal(attempted.workspace, 'music-video');
  await assert.rejects(f.service.setMusicVideoMetadata('env', privateWork.id, { revision: attempted.revision, musicVideo: { ...musicVideo, workId: 'another_work' } }), { statusCode: 403 });
  await assert.rejects(f.service.setMusicVideoMetadata('env', ordinary.id, { revision: ordinary.revision, musicVideo }), { statusCode: 403 });
  const revised = await f.service.setMusicVideoMetadata('env', privateWork.id, { revision: attempted.revision, musicVideo: { ...musicVideo, visualDirection: 'Updated authored visual direction' } });
  await f.restart();
  const reopened = await f.service.get('env', privateWork.id);
  assert.equal(reopened.workspace, 'music-video'); assert.equal(reopened.musicVideo.visualDirection, revised.musicVideo.visualDirection);
  assert.equal(reopened.musicVideo.source.settings.recipeId, 'ace-step-1.5');
  assert.deepEqual((await f.service.listAll()).items.map(item => item.id), [ordinary.id]);
  assert.equal(f.submissions.length, 0);
});

test('music video assembly passes immutable song and exact selected take provenance to media without a Director inspector', async t => {
  const f = await fixture(t), metadata = { workId: 'music_work_2', source: { assetId: 'song_2', revision: audioRevision, duration: 2, lyrics: 'Original song words', style: 'Piano', settings: { recipeId: 'yue2' } }, visualDirection: 'A bright scene', scenes: [{ id: 'scene_1', start: 0, duration: 2 }] };
  let project = await f.service.createMusicVideo('env', { name: 'Music video provenance', scenes: [scene('scene_1')] }, metadata);
  await f.service.generate('env', project.id, { revision: project.revision, sceneIds: ['scene_1'] }); project = await settled(f, project.id);
  const take = project.scenes[0].candidates.find(item => item.promptId === project.scenes[0].selectedCandidateId);
  project = await f.service.save('env', project.id, { revision: project.revision, timeline: [timelineClip('scene_1', take.promptId, { trimEnd: 2 })] });
  await f.service.exportProject('env', project.id, { revision: project.revision, format: 'mp4' }); project = await settled(f, project.id);
  assert.equal(project.exports[0].status, 'complete'); assert.equal(f.exports.length, 1);
  const payload = f.exports[0]; assert.equal(payload.musicVideo.workId, metadata.workId); assert.deepEqual(payload.musicVideo.source, metadata.source);
  assert.equal(payload.musicVideo.scenes[0].candidate.promptId, take.promptId); assert.deepEqual(payload.musicVideo.scenes[0].candidate.settings, take.settings);
  assert.equal(project.directorVerification, undefined);
});

test('Director video admission checks the actual ordered batch while retaining complete film authority', async t => {
  const f = await fixture(t), ids = ['opening', 'continuation', 'future-cut'];
  const project = (await f.call('', { name: 'Scoped Director film', scenes: ids.map(id => scene(id)) })).data;
  const authority = { id: 'director-scope', environmentId: 'env', story: { status: 'confirmed', script: 'Complete unchanged film source.' },
    plan: { shots: ids.map(id => ({ id, action: 'Complete source for ' + id })) } };
  const calls = [], stoppedBeforeMutation = Object.assign(new Error('Admission recorded'), { code: 'test-admission-recorded' });
  const inspector = { async preflight(context, env, options) { calls.push({ context, env, options }); throw stoppedBeforeMutation; }, async inspect() {} };
  const registered = await f.service.configureDirectorVerification('env', project.id,
    { revision: project.revision, ownerId: authority.id, project: authority }, inspector);
  for (const [requested, expected] of [[['opening'], ['opening']], [['continuation', 'opening'], ['opening', 'continuation']], [['future-cut'], ['future-cut']]]) {
    await assert.rejects(f.call('/' + project.id + '/generate', { revision: registered.revision, sceneIds: requested }), { code: stoppedBeforeMutation.code });
    const call = calls.at(-1);
    assert.deepEqual(call.options.shotIds, expected);
    assert.deepEqual(call.context, authority, 'Earlier and future source context remains available to the current-shot inspector.');
    assert.equal(call.env, 'env');
  }
  assert.equal(f.submissions.length, 0);
  assert.equal((await f.call('/' + project.id)).data.run, null, 'No generation starts when selected-shot admission fails.');
});
async function observed(f, id, predicate) {
  for (let n = 0; n < 200; n++) {
    const project = (await f.call('/' + id)).data;
    if (predicate(project)) return project;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('Expected video project state was not observed.');
}

async function savedFilmFixture(t) {
  const receipts = new Map(), assembled = [], saved = [], deleted = [], restored = []; let failSave = false;
  const f = await fixture(t, { media: {
    async probe(env, { source }) { return { duration: 2, width: 640, height: 384, fps: 24, filename: source.promptId + '.mp4', revision: 'a'.repeat(64) }; },
    async assemblyKey(env, value) { return createHash('sha256').update(JSON.stringify({ env, clips: value.clips.map(({ source, sourceRevision, trimStart, trimEnd }) => ({ source, sourceRevision, trimStart, trimEnd })), format: value.format, width: value.width, height: value.height, fps: value.fps })).digest('hex'); },
    async export(env, value) { assembled.push(value); const receipt = { id: value.exportId, environmentId: env, projectId: value.projectId, assemblyKey: value.assemblyKey, status: 'complete', format: value.format, clips: structuredClone(value.clips), duration: 2, fileAvailable: true, filename: value.name + '.mp4' }; receipts.set(receipt.id, receipt); return structuredClone(receipt); },
    async get(env, id) { const receipt = receipts.get(id); if (!receipt || receipt.environmentId !== env) throw Object.assign(new Error('Unknown film'), { statusCode: 404 }); return structuredClone(receipt); },
    async saveFilm(env, id, { folder } = {}) { saved.push({ env, id, folder }); const receipt = receipts.get(id); Object.assign(receipt, failSave ? { saveStatus: 'failed', saveError: 'Folder temporarily unavailable' } : { saveStatus: 'saved', assetId: 'image_' + id, outputPath: (folder || 'default') + '/' + id + '.mp4', outputAvailable: true }); if (!failSave) delete receipt.saveError; return structuredClone(receipt); },
    async trashExport(env, id) { deleted.push(id); const receipt = receipts.get(id); Object.assign(receipt, { deletedAt: new Date().toISOString(), saveStatus: 'deleted', fileAvailable: false, outputAvailable: false }); return structuredClone(receipt); },
    async restoreExport(env, id) { restored.push(id); const receipt = receipts.get(id); Object.assign(receipt, { deletedAt: null, saveStatus: 'saved', fileAvailable: true, outputAvailable: true }); return structuredClone(receipt); },
  } });
  f.records.set('take-one', doneJob('take-one'));
  const created = (await f.call('', { draft })).data;
  const project = (await f.call('/' + created.id + '/save', { revision: created.revision, timeline: [timelineClip('timeline-one', 'take-one')] })).data;
  return { ...f, get service() { return f.service; }, project, receipts, assembled, saved, deleted, restored, failSave(value) { failSave = value; } };
}

test('Assemble and save reuses film contents across authoring revisions and preserves ordered trims and format options', async t => {
  const f = await savedFilmFixture(t); let project = f.project;
  await f.call('/' + project.id + '/export', { revision: project.revision, saveFilm: true }); project = await settled(f, project.id);
  const first = project.exports[0]; assert.equal(first.saveStatus, 'saved'); assert.equal(f.assembled.length, 1);
  assert.equal(f.saved.length, 1); assert.equal(f.assembled[0].assemblyKey, first.assemblyKey);
  project = (await f.call('/' + project.id + '/save', { revision: project.revision, name: 'Renamed work', timeline: [{ ...project.timeline[0], id: 'new-placement', name: 'Renamed placement' }] })).data;
  project = (await f.call('/' + project.id + '/export', { revision: project.revision, saveFilm: true })).data;
  assert.equal(project.exports.length, 1); assert.equal(project.exports[0].id, first.id); assert.equal(f.assembled.length, 1);
  project = (await f.call('/' + project.id + '/save', { revision: project.revision, timeline: [{ ...project.timeline[0], trimStart: .5 }] })).data;
  await f.call('/' + project.id + '/export', { revision: project.revision, saveFilm: true }); project = await settled(f, project.id);
  assert.equal(project.exports.length, 2); assert.equal(f.assembled.length, 2);
  await f.call('/' + project.id + '/export', { revision: project.revision, saveFilm: true, format: 'webm' }); project = await settled(f, project.id);
  assert.equal(project.exports.length, 3); assert.equal(f.assembled.length, 3);
  assert.notEqual(project.exports[1].assemblyKey, first.assemblyKey); assert.notEqual(project.exports[2].assemblyKey, project.exports[1].assemblyKey);
});

test('saved film retry does not assemble again and film deletion/restoration retain history with revision and ownership checks', async t => {
  const f = await savedFilmFixture(t); let project = f.project; f.failSave(true);
  await f.call('/' + project.id + '/export', { revision: project.revision, saveFilm: true }); project = await settled(f, project.id);
  const id = project.exports[0].id; assert.equal(project.exports[0].status, 'complete'); assert.equal(project.exports[0].saveStatus, 'failed');
  f.failSave(false);
  project = await f.service.saveExport('env', project.id, id, { revision: project.revision, saveFolder: 'chosen' });
  assert.equal(f.assembled.length, 1); assert.equal(project.exports[0].saveStatus, 'saved'); assert.equal(project.exports[0].saveError, undefined);
  assert.equal(project.exports[0].outputPath, 'chosen/' + id + '.mp4');
  await assert.rejects(f.service.deleteExport('env', project.id, id, { revision: project.revision - 1 }), { statusCode: 409 });
  assert.equal(f.deleted.length, 0);
  const before = structuredClone(project.exports[0]);
  project = await f.service.deleteExport('env', project.id, id, { revision: project.revision });
  assert.equal(project.exports.length, 1); assert.equal(project.exports[0].saveStatus, 'deleted'); assert.ok(project.exports[0].deletedAt);
  assert.deepEqual(project.exports[0].clips, before.clips); assert.equal(project.exports[0].duration, before.duration);
  const foreign = (await f.call('', { draft })).data;
  await assert.rejects(f.service.restoreExport('env', foreign.id, id, { revision: foreign.revision }), { statusCode: 404 }); assert.equal(f.restored.length, 0);
  project = await f.service.restoreExport('env', project.id, id, { revision: project.revision });
  assert.equal(project.exports[0].deletedAt, null); assert.equal(project.exports[0].assetId, before.assetId); assert.equal(project.exports[0].saveStatus, 'saved');
  assert.equal(f.assembled.length, 1);
});

test('deleted film history frees export capacity while stale and foreign receipts cannot mutate file storage', async t => {
  const f = await savedFilmFixture(t); let project = f.project;
  await f.call('/' + project.id + '/export', { revision: project.revision, saveFilm: true }); project = await settled(f, project.id);
  const original = project.exports[0], file = join(f.directory, project.id + '.json'), stored = JSON.parse(await readFile(file, 'utf8'));
  stored.exports.push(...Array.from({ length: 31 }, (_, index) => ({ id: 'older-' + index, projectId: project.id, status: 'complete', format: 'mp4', clips: original.clips })));
  await writeFile(file, JSON.stringify(stored)); await f.restart();
  await assert.rejects(f.call('/' + project.id + '/export', { revision: project.revision, saveFilm: true, format: 'webm' }), { statusCode: 409 }); assert.equal(f.assembled.length, 1);
  project = await f.service.deleteExport('env', project.id, original.id, { revision: project.revision });
  await f.call('/' + project.id + '/export', { revision: project.revision, saveFilm: true, format: 'webm' }); project = await settled(f, project.id);
  assert.equal(project.exports.length, 33); assert.equal(project.exports.filter(item => !item.deletedAt).length, 32); assert.equal(f.assembled.length, 2);
  await assert.rejects(f.service.restoreExport('env', project.id, original.id, { revision: project.revision }), { statusCode: 409 }); assert.equal(f.restored.length, 0);
  const available = project.exports.at(-1), current = f.receipts.get(available.id); current.projectId = 'foreign-project';
  await assert.rejects(f.service.deleteExport('env', project.id, available.id, { revision: project.revision }), { statusCode: 404 }); assert.equal(f.deleted.length, 1);
});

test('persisted completed exports gain current verified storage metadata on get and list without changing saved work', async t => {
  let current;
  const calls = [];
  const f = await fixture(t, { media: { async get(environmentId, exportId) { calls.push({ environmentId, exportId }); return structuredClone(current); } } });
  const project = (await f.call('', { draft })).data, exportId = 'saved-export';
  const file = join(f.directory, project.id + '.json'), saved = JSON.parse(await readFile(file, 'utf8'));
  saved.exports = [{ id: exportId, status: 'complete', projectId: project.id, url: '/api/old-export', duration: 60,
    storagePath: 'C:/old/film.mp4', storageFolder: 'C:/old', sizeBytes: 999, fileAvailable: true }];
  const before = JSON.stringify(saved); await writeFile(file, before);
  current = { id: exportId, projectId: project.id, environmentId: 'env', filename: 'Film.mp4', url: '/api/current-export',
    storagePath: join(f.directory, 'current.mp4'), storageFolder: f.directory, sizeBytes: 1234, fileAvailable: true };
  await f.restart();
  const read = (await f.call('/' + project.id)).data, listed = (await f.call()).data.items.find(item => item.id === project.id);
  for (const record of [read.exports[0], listed.exports[0]]) {
    assert.equal(record.storagePath, current.storagePath); assert.equal(record.storageFolder, current.storageFolder);
    assert.equal(record.sizeBytes, 1234); assert.equal(record.fileAvailable, true); assert.equal(record.url, current.url);
    assert.equal(record.duration, 60); assert.equal(record.status, 'complete');
  }
  assert.ok(calls.every(call => call.environmentId === 'env' && call.exportId === exportId));
  assert.equal(read.revision, saved.revision); assert.equal(await readFile(file, 'utf8'), before);
  current = { id: exportId, projectId: project.id, environmentId: 'env', fileAvailable: false };
  const missing = (await f.call('/' + project.id)).data.exports[0];
  assert.equal(missing.status, 'complete'); assert.equal(missing.fileAvailable, false);
  for (const key of ['storagePath', 'storageFolder', 'sizeBytes']) assert.equal(key in missing, false);
  current = { ...current, projectId: 'another-project', fileAvailable: true, storagePath: 'C:/another/film.mp4' };
  const foreign = (await f.call('/' + project.id)).data.exports[0];
  assert.equal(foreign.fileAvailable, false); assert.equal('storagePath' in foreign, false);
  assert.equal(await readFile(file, 'utf8'), before);
});

test('saved video authoring can rerun on a replacement while each completed run keeps its installation binding', async t => {
  let current={adapterId:'comfy',environmentId:'env',registryId:'comfy:env',identity:'original',profileRevision:'first',profile:{software:{version:'first'}}};
  const forwarded=[];let serial=0;
  const f=await fixture(t,{validateExecutionBinding:async(env,value)=>{
    assert.equal(env,'env');if(value&&value.identity!==current.identity)throw Object.assign(new Error('Installation changed.'),{statusCode:409,code:'execution_binding_changed'});return structuredClone(value||current);
  },generate:async(env,body)=>{forwarded.push(structuredClone(body.executionBinding));const job=doneJob('bound-'+ ++serial,{settings:structuredClone(body.settings),executionBinding:structuredClone(body.executionBinding)});f.records.set(job.promptId,job);return{job,settings:body.settings};}});
  const requested=structuredClone(current),created=(await f.call('',{scenes:[scene('one'),scene('two')],executionBinding:requested})).data;
  requested.profile.software.version='caller mutation';assert.deepEqual(created.executionBinding,current);
  await f.restart();assert.deepEqual((await f.call('/'+created.id)).data.executionBinding,current);
  await f.call(`/${created.id}/generate`,{revision:created.revision,sceneIds:['one','two']});const completed=await settled(f,created.id);
  assert.equal(completed.run.status,'complete');assert.deepEqual(forwarded,[current,current]);assert.deepEqual(completed.run.executionBinding,current);
  current={...current,identity:'replacement',profileRevision:'second',profile:{software:{version:'second'}}};await f.restart();
  const readable=(await f.call('/'+created.id)).data;assert.equal(readable.executionBinding.identity,'original');assert.equal(readable.scenes[0].candidates[0].promptId,'bound-1');
  const before=await readFile(join(f.directory,created.id+'.json'),'utf8');
  await assert.rejects(f.call(`/${created.id}/generate`,{revision:readable.revision,sceneIds:['one'],executionBinding:created.executionBinding}),{code:'execution_binding_changed'});
  assert.equal(forwarded.length,2);assert.equal(await readFile(join(f.directory,created.id+'.json'),'utf8'),before);
  await f.call(`/${created.id}/generate`,{revision:readable.revision,sceneIds:['one'],executionBinding:current});
  const rerun=await settled(f,created.id);
  assert.equal(rerun.run.status,'complete');assert.deepEqual(rerun.executionBinding,current);assert.deepEqual(rerun.run.executionBinding,current);
  assert.deepEqual(rerun.runs.find(run=>run.id===completed.run.id),completed.runs.find(run=>run.id===completed.run.id));
  assert.deepEqual(rerun.scenes[0].candidates[0],completed.scenes[0].candidates[0]);
  assert.equal(rerun.scenes[0].candidates[0].executionBinding.identity,'original');assert.deepEqual(rerun.scenes[0].candidates[1].executionBinding,current);
  assert.deepEqual(forwarded,[created.executionBinding,created.executionBinding,current]);
  const fresh=(await f.call('',{draft})).data;assert.equal(fresh.executionBinding,undefined);
});

test('opening video authoring does not capture an installation and execution captures the current one', async t => {
  let enabled=false,current={adapterId:'comfy',environmentId:'env',registryId:'comfy:env',identity:'original',profile:{version:'first'}};
  const f=await fixture(t,{validateExecutionBinding:async(env,value)=>{
    if(!enabled)return undefined;if(value&&value.identity!==current.identity)throw Object.assign(new Error('Installation changed.'),{code:'execution_binding_changed',statusCode:409});return structuredClone(value||current);
  }}),created=(await f.call('',{draft})).data;
  assert.equal(created.executionBinding,undefined);enabled=true;await f.restart();
  const before=await readFile(join(f.directory,created.id+'.json'),'utf8');
  const inspected=(await f.call('/'+created.id)).data;assert.equal(inspected.revision,created.revision);assert.equal(inspected.executionBinding,undefined);
  assert.equal(await readFile(join(f.directory,created.id+'.json'),'utf8'),before);
  current={...current,identity:'replacement'};await f.restart();assert.equal((await f.call('/'+created.id)).data.executionBinding,undefined);
  await f.call(`/${created.id}/generate`,{revision:created.revision,sceneIds:created.scenes.map(item=>item.id)});
  const generated=await settled(f,created.id);assert.equal(generated.run.status,'complete');assert.deepEqual(generated.run.executionBinding,current);
});

test('a running video sequence stays on its captured installation when that environment is replaced', async t => {
  let current={adapterId:'comfy',environmentId:'env',registryId:'comfy:env',identity:'original'},releases=0;
  const original=structuredClone(current),forwarded=[];
  const f=await fixture(t,{validateExecutionBinding:async(env,value)=>{
    if(value&&value.identity!==current.identity)throw Object.assign(new Error('Installation changed.'),{statusCode:409,code:'execution_binding_changed'});return structuredClone(value||current);
  },generate:async(env,body)=>{
    forwarded.push(structuredClone(body.executionBinding));
    const job=doneJob('bound-one',{settings:structuredClone(body.settings),executionBinding:structuredClone(body.executionBinding)});f.records.set(job.promptId,job);
    current={...current,identity:'replacement'};return{job,settings:body.settings};
  },releaseMemory:async()=>{releases++;return{requested:true};}});
  const created=(await f.call('',{scenes:[scene('one'),scene('two')]})).data;
  await f.call(`/${created.id}/generate`,{revision:created.revision,sceneIds:['one','two']});
  const result=await settled(f,created.id);
  assert.equal(result.run.status,'failed');assert.match(result.run.error,/Installation changed/);assert.deepEqual(result.run.executionBinding,original);
  assert.deepEqual(forwarded,[original]);assert.equal(result.scenes[0].candidates.length,1);assert.equal(result.scenes[1].candidates.length,0);
  for(let n=0;n<100&&!((await f.call('/'+created.id)).data.run.memoryRelease);n++)await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(releases,0);assert.equal((await f.call('/'+created.id)).data.run.memoryRelease.requested,false);
});

test('a saved project executes in an explicitly selected different environment without moving authoring or history', async t => {
  const bindings=Object.fromEntries(['env','other'].map(environmentId=>[environmentId,{adapterId:'comfy',environmentId,registryId:'comfy:'+environmentId,identity:environmentId+'-installation'}]));
  const forwarded=[],copies=[],releases=[];let serial=0;
  const f=await fixture(t,{
    validateExecutionBinding:async(env,value)=>{if(value&&value.identity!==bindings[env].identity)throw Object.assign(new Error('Binding mismatch'),{statusCode:409,code:'execution_binding_mismatch'});return structuredClone(value||bindings[env]);},
    sources:{async clone(origin,id,target){copies.push({origin,id,target});return{id:'copied-'+id};}},
    generate:async(env,body)=>{forwarded.push({env,body:structuredClone(body)});const job=doneJob('target-'+ ++serial,{environmentId:env,settings:structuredClone(body.settings),executionBinding:structuredClone(body.executionBinding)});f.records.set(job.promptId,job);return{job,settings:body.settings};},
    releaseMemory:async env=>{releases.push(env);return{requested:true};},
  });
  const imageScene=scene('one',{settings:{...draft,mode:'image',sourceId:'original-image',lastSourceId:'original-image'}});
  const project=(await f.call('',{scenes:[imageScene],executionBinding:bindings.env})).data;
  const original=(await f.call(`/${project.id}/generate`,{revision:project.revision,sceneIds:['one']})).data;
  // Completed media is committed before the separate memory-release receipt.
  // Capture the full durable run before asserting that a later run preserves it.
  const first=await memorySettled(f,project.id);
  const before=await readFile(join(f.directory,project.id+'.json'),'utf8');
  await assert.rejects(f.call(`/${project.id}/generate`,{revision:first.revision,sceneIds:['one'],executionEnvironmentId:'other',executionBinding:bindings.env}),{code:'execution_binding_mismatch'});
  assert.equal(await readFile(join(f.directory,project.id+'.json'),'utf8'),before);
  await f.call(`/${project.id}/generate`,{revision:first.revision,sceneIds:['one'],executionEnvironmentId:'other',executionBinding:bindings.other});
  const second=await memorySettled(f,project.id);
  assert.equal(second.environmentId,'env');assert.equal(second.run.executionEnvironmentId,'other');assert.deepEqual(second.run.executionBinding,bindings.other);
  assert.deepEqual(second.scenes[0].settings,imageScene.settings);assert.deepEqual(second.scenes[0].candidates[0],first.scenes[0].candidates[0]);
  assert.deepEqual(second.runs.find(run=>run.id===original.run.id),first.runs.find(run=>run.id===original.run.id));
  assert.equal(second.scenes[0].candidates[1].environmentId,'other');assert.equal(second.scenes[0].candidates[1].settings.sourceId,'copied-original-image');
  assert.deepEqual(copies,[{origin:'env',id:'original-image',target:'other'}]);assert.deepEqual(forwarded.map(row=>row.env),['env','other']);
  assert.equal(forwarded[1].body.settings.lastSourceId,forwarded[1].body.settings.sourceId);
  assert.ok(f.service.referencedPromptIds('env').has('target-1'));assert.ok(!f.service.referencedPromptIds('env').has('target-2'));assert.ok(f.service.referencedPromptIds('other').has('target-2'));
  const targetSource={kind:'job',promptId:'target-2',fileIndex:0,environmentId:'other'};
  const arranged=(await f.call(`/${project.id}/save`,{revision:second.revision,timeline:[{id:'target-clip',source:targetSource}]})).data;
  assert.deepEqual(arranged.timeline[0].source,targetSource);
  await f.restart();const opened=(await f.call('/'+project.id)).data;assert.equal(opened.environmentId,'env');assert.equal(opened.scenes[0].candidates[1].environmentId,'other');
  assert.deepEqual(opened.timeline[0].source,targetSource);
});

test('cross-environment queued video runs remain owned by their execution target for polling and stop', async t => {
  const polls=[],cancels=[];let f;
  f=await fixture(t,{generate:async(env,body)=>{const job=doneJob('target-queued',{environmentId:env,status:'queued',files:[],settings:body.settings});f.records.set(job.promptId,job);return{job,settings:body.settings};},
    getJob:async(env,id)=>{polls.push(env);const job=f.records.get(id);assert.equal(job.environmentId,env);return structuredClone(job);},
    cancelJob:async(env,id)=>{cancels.push({env,id});f.records.set(id,{...f.records.get(id),status:'canceled'});}});
  const project=(await f.call('',{scenes:[scene('one')]})).data;
  await f.call(`/${project.id}/generate`,{revision:project.revision,sceneIds:['one'],executionEnvironmentId:'other'});
  for(let n=0;n<100&&!polls.length;n++)await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(f.service.busy('other'),true);assert.equal(f.service.busy('env'),false);
  await f.call(`/${project.id}/stop`,{});const stopped=await settled(f,project.id);
  assert.equal(stopped.run.status,'canceled');assert.deepEqual(cancels,[{env:'other',id:'target-queued'}]);assert.ok(polls.every(env=>env==='other'));
});

test('Director reference inputs persist in authoring and transfer in order to a different execution engine', async t => {
  const copies = [], submitted = []; let f;
  f = await fixture(t, { sources: { async clone(origin, id, target) { copies.push({ origin, id, target }); return { id: 'copied-' + id }; } },
    generate: async (env, body) => {
      submitted.push({ env, settings: structuredClone(body.settings) });
      const job = doneJob('ref-job', { environmentId: env, settings: body.settings });
      f.records.set(job.promptId, job); return { job, settings: body.settings };
    } });
  const refSettings = { ...draft, recipeId: 'minimax-h3-ref2va', mode: 'reference', referenceSourceIds: ['character', 'location'],
    refImageSize: 'match', samplingProfileId: 'lightx2v-ref2va-4step' };
  const project = (await f.call('', { scenes: [scene('ref-shot', { settings: refSettings })] })).data;
  await f.restart();
  assert.deepEqual((await f.call('/' + project.id)).data.scenes[0].settings, refSettings);
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: ['ref-shot'], executionEnvironmentId: 'other' });
  const complete = await settled(f, project.id);
  assert.equal(complete.run.status, 'complete');
  assert.deepEqual(complete.scenes[0].settings.referenceSourceIds, ['character', 'location']);
  assert.deepEqual(submitted[0].settings.referenceSourceIds, ['copied-character', 'copied-location']);
  assert.deepEqual(copies, [{ origin: 'env', id: 'character', target: 'other' }, { origin: 'env', id: 'location', target: 'other' }]);
  assert.equal(complete.scenes[0].candidates[0].settings.samplingProfileId, refSettings.samplingProfileId);
  for (const invalid of [['same', 'same'], ['../path'], Array.from({ length: 10 }, (_, i) => `ref${i}`)]) {
    await assert.rejects(f.call('', { scenes: [scene('invalid', { settings: { ...refSettings, referenceSourceIds: invalid } })] }), { statusCode: 400 });
  }
});

test('a cross-environment continuation reads its historical clip owner and stores the new starting frame for its selected target', async t => {
  const frames=[],inputs=[],submitted=[];let serial=0;
  const f=await fixture(t,{generate:async(env,body)=>{submitted.push({env,settings:structuredClone(body.settings)});const job=doneJob('continue-'+ ++serial,{environmentId:env,settings:structuredClone(body.settings)});f.records.set(job.promptId,job);return{job,settings:body.settings};},
    media:{async frame(env,body){frames.push({env,...body});return{dataUrl:'data:image/png;base64,YQ=='};}},
    sources:{async source(env,body){inputs.push({env,body});return{id:'frame-in-'+env};}}});
  const project=(await f.call('',{scenes:[scene('one'),scene('two',{continuation:{sceneId:'one'}})]})).data;
  await f.call(`/${project.id}/generate`,{revision:project.revision,sceneIds:['one']});const original=await settled(f,project.id);
  await f.call(`/${project.id}/generate`,{revision:original.revision,sceneIds:['two'],executionEnvironmentId:'other'});const continued=await settled(f,project.id);
  assert.equal(continued.run.status,'complete');assert.equal(frames[0].env,'env');assert.equal(frames[0].promptId,'continue-1');assert.equal(inputs[0].env,'other');
  assert.deepEqual(submitted.map(row=>row.env),['env','other']);assert.equal(submitted[1].settings.sourceId,'frame-in-other');
  assert.deepEqual(continued.scenes[0].candidates[0],original.scenes[0].candidates[0]);assert.equal(continued.scenes[1].candidates[0].environmentId,'other');
  assert.equal(continued.scenes[1].candidates[0].continuation.candidateId,'continue-1');assert.equal(continued.scenes[1].settings.sourceId,undefined);
});

test('removed origin registration does not prevent reading or editing a saved video authoring project', async t => {
  let retired=false;
  const f=await fixture(t,{getEnvironment(id){if(retired&&id==='env')throw Object.assign(Error('Removed registration'),{statusCode:404});return{id};}});
  const project=(await f.call('',{draft})).data;retired=true;
  const read=(await f.call('/'+project.id)).data;assert.equal(read.id,project.id);assert.equal(read.revision,project.revision);
  const saved=(await f.call(`/${project.id}/save`,{revision:project.revision,name:'Preserved authoring'})).data;assert.equal(saved.name,'Preserved authoring');
  assert.equal((await f.service.list('env')).items[0].id,project.id);
});

test('saved video work distinguishes deliberate saves from authoring autosaves and preserves metadata-only selection', async t => {
  const f=await fixture(t),created=(await f.call('',{draft})).data;
  assert.equal(created.saveKind,'auto');assert.ok(Number.isFinite(Date.parse(created.savedAt)));assert.equal(created.deletedAt,null);
  const manual=(await f.call(`/${created.id}/save`,{revision:created.revision,saveKind:'manual'})).data;
  assert.equal(manual.saveKind,'manual');const manuallySavedAt=manual.savedAt;
  const renamed=(await f.call(`/${created.id}/save`,{revision:manual.revision,name:'A deliberate saved work',scenes:manual.scenes.map(({candidates,staleContinuation,...scene})=>scene)})).data;
  assert.equal(renamed.saveKind,'manual');assert.equal(renamed.savedAt,manuallySavedAt);
  const edited=(await f.call(`/${created.id}/save`,{revision:renamed.revision,scenes:renamed.scenes.map(({candidates,staleContinuation,...scene})=>({...scene,settings:{...scene.settings,prompt:'An edited video action'}}))})).data;
  assert.equal(edited.saveKind,'auto');assert.equal(edited.scenes[0].settings.prompt,'An edited video action');
  const before=await readFile(join(f.directory,created.id+'.json'),'utf8');
  await assert.rejects(f.call(`/${created.id}/save`,{revision:edited.revision,saveKind:'unknown'}),{statusCode:400});
  await assert.rejects(f.call(`/${created.id}/save`,{revision:edited.revision,saveKind:'manual',scenes:[]}),{statusCode:400});
  assert.equal(await readFile(join(f.directory,created.id+'.json'),'utf8'),before);await f.restart();
  assert.equal((await f.call('/'+created.id)).data.saveKind,'auto');assert.equal((await f.call()).data.items[0].saveKind,'auto');
});

test('deleted video works preserve scenes, output references and exports while stale saves cannot resurrect them', async t => {
  const f=await fixture(t),created=(await f.call('',{draft,saveKind:'manual'})).data;
  await f.call(`/${created.id}/generate`,{revision:created.revision,sceneIds:created.scenes.map(scene=>scene.id)});const generated=await settled(f,created.id);
  await f.call(`/${created.id}/export`,{revision:generated.revision,target:'clip',source:{kind:'job',promptId:generated.scenes[0].selectedCandidateId,fileIndex:0},width:640,height:384,fps:24});const original=await settled(f,created.id),references=[...f.service.referencedPromptIds('env')];
  const deleted=(await f.call(`/${created.id}/delete`,{revision:original.revision})).data;
  assert.ok(Number.isFinite(Date.parse(deleted.deletedAt)));assert.equal(deleted.saveKind,'manual');assert.equal(deleted.savedAt,original.savedAt);
  for(const key of ['scenes','clips','timeline','clipNames','audioTrack','run','runs','exports'])assert.deepEqual(deleted[key],original[key],key);
  assert.deepEqual((await f.call()).data.items,[]);assert.deepEqual([...f.service.referencedPromptIds('env')],references);
  const all=await f.service.handle({method:'GET',path:'/api/comfy/environments/env/video/projects',query:new URLSearchParams({includeDeleted:'true'})});assert.equal(all.data.items[0].deletedAt,deleted.deletedAt);
  const before=await readFile(join(f.directory,created.id+'.json'),'utf8'),submissionCount=f.submissions.length;
  await assert.rejects(f.call(`/${created.id}/save`,{revision:original.revision,name:'A stale browser',scenes:original.scenes}),{statusCode:409,code:'video_project_deleted'});
  await assert.rejects(f.call(`/${created.id}/generate`,{revision:deleted.revision,sceneIds:deleted.scenes.map(scene=>scene.id)}),{statusCode:409,code:'video_project_deleted'});
  await assert.rejects(f.call(`/${created.id}/duplicate`,{revision:deleted.revision}),{statusCode:409,code:'video_project_deleted'});
  await assert.rejects(f.call('/'+created.id),{statusCode:409,code:'video_project_deleted'});
  assert.equal(f.submissions.length,submissionCount);assert.equal(await readFile(join(f.directory,created.id+'.json'),'utf8'),before);
  await f.restart();assert.deepEqual((await f.call()).data.items,[]);assert.equal((await f.service.list('env',{includeDeleted:true})).items.length,1);
  await assert.rejects(f.call(`/${created.id}/restore`,{revision:original.revision}),{statusCode:409});
  const restored=(await f.call(`/${created.id}/restore`,{revision:deleted.revision})).data;assert.equal(restored.deletedAt,null);assert.equal(restored.saveKind,'manual');
  for(const key of ['scenes','clips','timeline','audioTrack','exports'])assert.deepEqual(restored[key],original[key],key);
  await assert.rejects(f.call(`/${created.id}/save`,{revision:original.revision,name:'A stale browser after restore'}),{statusCode:409});assert.equal((await f.call()).data.items.length,1);
});

test('saved work deletion and restoration use environment ownership, strict bodies and atomic revisions', async t => {
  const f=await fixture(t),created=(await f.call('',{draft})).data,revision=created.revision;
  await assert.rejects(f.call(`/${created.id}/delete`,{revision},'POST','other'),{statusCode:404});
  await assert.rejects(f.call(`/${created.id}/delete`,{revision,deletedAt:'client clock'}),{statusCode:400});
  await assert.rejects(f.call(`/${created.id}/delete`,{revision:0}),{statusCode:400});
  const attempts=await Promise.allSettled([f.call(`/${created.id}/delete`,{revision}),f.call(`/${created.id}/save`,{revision,name:'Concurrent edit'})]);
  assert.equal(attempts.filter(result=>result.status==='fulfilled').length,1);assert.equal(attempts.filter(result=>result.status==='rejected'&&result.reason.statusCode===409).length,1);
  const tombstone=(await f.service.list('env',{includeDeleted:true})).items[0];assert.ok(tombstone.deletedAt);
  const restored=(await f.call(`/${created.id}/restore`,{revision:tombstone.revision})).data;
  const redeleted=(await f.call(`/${created.id}/delete`,{revision:restored.revision})).data;
  await assert.rejects(f.call(`/${created.id}/restore`,{revision:tombstone.revision}),{statusCode:409});assert.equal((await f.service.list('env',{includeDeleted:true})).items[0].deletedAt,redeleted.deletedAt);
  await assert.rejects(f.service.handle({method:'GET',path:'/api/comfy/environments/env/video/projects',query:{includeDeleted:'anything'}}),{statusCode:400});
});

test('active video jobs and exports refuse work deletion before any tombstone is written', async t => {
  const f=await fixture(t);f.setAuto(false);const created=(await f.call('',{draft})).data;
  const running=(await f.call(`/${created.id}/generate`,{revision:created.revision,sceneIds:created.scenes.map(scene=>scene.id)})).data;
  for(let i=0;i<100&&!(await f.call('/'+created.id)).data.run.currentPromptId;i++)await new Promise(resolve=>setTimeout(resolve,5));
  const before=await readFile(join(f.directory,created.id+'.json'),'utf8');await assert.rejects(f.call(`/${created.id}/delete`,{revision:running.revision}),{statusCode:409});
  assert.equal((await f.service.list('env',{includeDeleted:true})).items[0].deletedAt,null);assert.equal(await readFile(join(f.directory,created.id+'.json'),'utf8'),before);
  await f.call(`/${created.id}/stop`,{});await settled(f,created.id);
  f.setAuto(true);const second=(await f.call('',{draft})).data;await f.call(`/${second.id}/generate`,{revision:second.revision,sceneIds:second.scenes.map(scene=>scene.id)});const completed=await settled(f,second.id);
  let finish;f.waitExport(()=>new Promise(resolve=>{finish=resolve;}));await f.call(`/${second.id}/export`,{revision:completed.revision,target:'clip',source:{kind:'job',promptId:completed.scenes[0].selectedCandidateId,fileIndex:0}});
  for(let i=0;i<100&&!finish;i++)await new Promise(resolve=>setTimeout(resolve,5));const exporting=(await f.call('/'+second.id)).data;
  await assert.rejects(f.call(`/${second.id}/delete`,{revision:exporting.revision}),{statusCode:409});assert.equal((await f.service.list('env',{includeDeleted:true})).items.find(item=>item.id===second.id).deletedAt,null);finish();await settled(f,second.id);
});

test('deleted works do not consume the active work limit and simultaneous restores cannot exceed it', async t => {
  const f=await fixture(t),template=(await f.call('',{draft})).data;
  const saved=JSON.parse(await readFile(join(f.directory,template.id+'.json'),'utf8'));
  await Promise.all(Array.from({length:300},async(_,index)=>{const id='10000000-0000-4000-8000-'+String(index).padStart(12,'0');await writeFile(join(f.directory,id+'.json'),JSON.stringify({...saved,id,deletedAt:index>=298?'2026-10-05T00:00:00.000Z':null}));}));
  await f.restart();assert.equal((await f.call()).data.items.length,299);assert.equal((await f.service.list('env',{includeDeleted:true})).items.length,301);
  const newWork=(await f.call('',{draft})).data;await assert.rejects(f.call('',{draft}),{statusCode:409});
  const deleted=(await f.service.list('env',{includeDeleted:true})).items.filter(item=>item.deletedAt);await assert.rejects(f.call(`/${deleted[0].id}/restore`,{revision:deleted[0].revision}),{statusCode:409});
  await f.call(`/${newWork.id}/delete`,{revision:newWork.revision});const restores=await Promise.allSettled(deleted.map(item=>f.call(`/${item.id}/restore`,{revision:item.revision})));
  assert.equal(restores.filter(result=>result.status==='fulfilled').length,1);assert.equal(restores.filter(result=>result.status==='rejected'&&result.reason.statusCode===409).length,1);assert.equal((await f.call()).data.items.length,300);
});

test('legacy video works default to autosaved and invalid persisted saved-work metadata is preserved', async t => {
  const f=await fixture(t),created=(await f.call('',{draft,saveKind:'manual'})).data,path=join(f.directory,created.id+'.json'),stored=JSON.parse(await readFile(path,'utf8'));
  delete stored.saveKind;delete stored.savedAt;delete stored.deletedAt;await writeFile(path,JSON.stringify(stored));await f.restart();const legacy=(await f.call('/'+created.id)).data;
  assert.equal(legacy.saveKind,'auto');assert.equal(legacy.savedAt,legacy.updatedAt);assert.equal(legacy.deletedAt,null);
  stored.saveKind='corrupt';const invalid=JSON.stringify(stored);await writeFile(path,invalid);await assert.rejects(f.restart(),{statusCode:503});assert.equal(await readFile(path,'utf8'),invalid);
});

test('model notice admission checks the requested H3 batch before writes and allows unrelated selected scenes', async t => {
  let acknowledged = false;
  const notices = [], events = [], f = await fixture(t, {
    assertModelNoticeAcknowledged(id) { notices.push(id); if (!acknowledged) throw Object.assign(new Error('Read the H3 notice'), { statusCode: 409, code: 'model_notice_required' }); },
    onActivity: event => events.push(event),
  });
  const created = (await f.call('', { scenes: [scene('ltx'), scene('h3', { settings: { ...draft, recipeId: 'minimax-h3' } })] })).data;
  const projectFile = join(f.directory, (await readdir(f.directory)).find(name => name.endsWith('.json'))), before = await readFile(projectFile, 'utf8'), eventCount = events.length;
  await assert.rejects(f.call(`/${created.id}/generate`, { revision: created.revision, sceneIds: ['ltx', 'h3'] }), { statusCode: 409, code: 'model_notice_required' });
  assert.deepEqual(f.submissions, []); assert.equal(await readFile(projectFile, 'utf8'), before); assert.equal(events.length, eventCount);
  assert.deepEqual((await f.call('/' + created.id)).data, created); assert.deepEqual(notices, ['minimax-h3']);
  await assert.rejects(f.call(`/${created.id}/generate`, { revision: created.revision, sceneIds: ['unknown', 'h3'] }), { statusCode: 400 });
  assert.deepEqual(notices, ['minimax-h3']);
  await f.call(`/${created.id}/generate`, { revision: created.revision, sceneIds: ['ltx'] });
  const ltxDone = await settled(f, created.id); assert.equal(f.submissions.length, 1); assert.equal(f.submissions[0].recipeId, 'ltx23'); assert.deepEqual(notices, ['minimax-h3']);
  acknowledged = true;
  await f.call(`/${created.id}/generate`, { revision: ltxDone.revision, sceneIds: ['h3'] });
  const h3Done = await settled(f, created.id); assert.equal(h3Done.run.status, 'complete'); assert.equal(f.submissions.length, 2); assert.equal(f.submissions[1].recipeId, 'minimax-h3');
  assert.deepEqual(notices, ['minimax-h3', 'minimax-h3', 'minimax-h3']);
});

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

test('H3 first and ending images persist through saves, copies and immutable generated takes', async t => {
  const f = await fixture(t), settings = { ...draft, recipeId: 'minimax-h3', mode: 'image', sourceId: 'opening-image', lastSourceId: 'ending-image', frames: 124, generateAudio: true,
    models: { primary: 'h3-base.safetensors', textEncoder: 'h3-encoder.safetensors', vae: 'h3-video.safetensors', audioVae: 'h3-audio.safetensors' } };
  const created = (await f.call('', { draft: settings, name: 'H3 frames', random: false })).data;
  await f.call(`/${created.id}/generate`, { revision: created.revision, sceneIds: [created.scenes[0].id] });
  let original = await settled(f, created.id);
  assert.equal(f.submissions.length, 1); assert.deepEqual(f.submissions[0], settings);
  assert.equal(original.scenes[0].candidates[0].settings.lastSourceId, 'ending-image');
  const rows = structuredClone(original.scenes); rows[0].settings.lastSourceId = 'different-ending';
  original = (await f.call(`/${created.id}/save`, { revision: original.revision, scenes: rows })).data;
  assert.equal(original.scenes[0].settings.lastSourceId, 'different-ending');
  assert.equal(original.scenes[0].candidates[0].settings.lastSourceId, 'ending-image');
  const copy = (await f.call(`/${original.id}/duplicate`, { revision: original.revision })).data;
  assert.deepEqual(copy.scenes[0].settings, original.scenes[0].settings);
  assert.deepEqual(copy.scenes[0].candidates, original.scenes[0].candidates);
  await f.restart();
  assert.deepEqual((await f.call('/' + original.id)).data, original);
  assert.deepEqual((await f.call('/' + copy.id)).data, copy);
  for (const lastSourceId of [null, 12, {}, 'x'.repeat(257)]) await assert.rejects(f.call('', { draft: { ...settings, lastSourceId } }), { statusCode: 400 });
});

test('duplicate creates independent project identities while retaining complete work and immutable sources',async t=>{
  const f=await fixture(t),source={kind:'asset',assetId:'kept-video'},job=doneJob('kept-result');f.records.set(job.promptId,job);
  f.assets.set(source.assetId,{environmentId:'env',info:{duration:4,width:640,height:384,fps:24,revision:'v1',filename:'kept.mp4',url:'/api/comfy/source/kept?revision=v1'}});
  f.audioAssets.set('kept-audio',{environmentId:'env',info:audioInfo()});
  const original=(await f.call('',{name:'Complete work',autoReleaseMemory:false,
    scenes:[scene('first',{importPromptId:job.promptId}),scene('next',{continuation:{sceneId:'first',candidateId:job.promptId}}),scene('from-edit',{continuation:{timelineId:'placement-a'}})],
    clips:[{id:'bin-a',name:'Original bin',source}],timeline:[{id:'placement-a',name:'First placement',source,trimStart:.25,trimEnd:2},timelineClip('placement-b',job.promptId,{trimStart:.5,trimEnd:1.5})],
    clipNames:[{source:timelineClip('unused',job.promptId).source,name:'Result alias'}],
    audioTrack:{source:{kind:'asset',assetId:'kept-audio'},trimStart:1,trimEnd:7,offset:2,volumeDb:-18,fadeIn:1,fadeOut:2}})).data;
  const probeCount=f.probes.length,audioCount=f.audioProbes.length,response=await f.call(`/${original.id}/duplicate`,{revision:original.revision,name:'Independent version'}),copy=response.data;
  assert.equal(response.status,201);assert.notEqual(copy.id,original.id);assert.equal(copy.name,'Independent version');assert.equal(copy.revision,1);assert.equal(copy.autoReleaseMemory,false);
  assert.equal(copy.scenes.length,3);assert.notEqual(copy.scenes[0].id,original.scenes[0].id);assert.deepEqual(copy.scenes[0].settings,original.scenes[0].settings);assert.deepEqual(copy.scenes[0].candidates,original.scenes[0].candidates);
  assert.equal(copy.scenes[1].continuation.sceneId,copy.scenes[0].id);assert.equal(copy.scenes[1].continuation.candidateId,job.promptId);assert.equal(copy.scenes[2].continuation.timelineId,copy.timeline[0].id);
  for(const key of ['clips','timeline'])assert.deepEqual(copy[key].map(({id,...item})=>item),original[key].map(({id,...item})=>item));
  assert.notEqual(copy.clips[0].id,original.clips[0].id);assert.notEqual(copy.timeline[0].id,original.timeline[0].id);assert.deepEqual(copy.audioTrack,original.audioTrack);assert.deepEqual(copy.clipNames,original.clipNames);
  assert.equal(copy.run,null);assert.deepEqual(copy.runs,[]);assert.deepEqual(copy.exports,[]);assert.equal(f.submissions.length,0);assert.equal(f.exports.length,0);assert.equal(f.probes.length,probeCount);assert.equal(f.audioProbes.length,audioCount);
  assert.deepEqual((await f.call('/'+original.id)).data,original);await f.call(`/${copy.id}/save`,{revision:1,name:'Edited copy',scenes:copy.scenes.map(item=>({...item,settings:{...item.settings,prompt:'Copy edit'}}))});assert.deepEqual((await f.call('/'+original.id)).data,original);
  await f.restart();const restored=(await f.call('/'+copy.id)).data;assert.equal(restored.name,'Edited copy');assert.deepEqual(restored.timeline,copy.timeline);assert.deepEqual(restored.audioTrack,copy.audioTrack);assert.deepEqual((await f.call('/'+original.id)).data,original);
});

test('duplicate requires the current revision, correct environment and idle source project',async t=>{
  const f=await fixture(t);f.setAuto(false);const original=(await f.call('',{draft})).data;
  await assert.rejects(f.call(`/${original.id}/duplicate`,{revision:0}),{statusCode:400});
  await assert.rejects(f.call(`/${original.id}/duplicate`,{revision:2}),{statusCode:409});
  await assert.rejects(f.call(`/${original.id}/duplicate`,{revision:1},'POST','other'),{statusCode:404});
  await f.call(`/${original.id}/generate`,{revision:1,sceneIds:[original.scenes[0].id]});
  const running=(await f.call('/'+original.id)).data;await assert.rejects(f.call(`/${original.id}/duplicate`,{revision:running.revision}),{statusCode:409});
  assert.equal((await f.call()).data.items.length,1);assert.equal((await readdir(f.directory)).filter(name=>name.endsWith('.json')).length,1);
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

test('project soundtrack retains verified source metadata and editable settings across save and restart', async t => {
  const f = await fixture(t), source = { kind: 'asset', assetId: 'music' };
  f.audioAssets.set(source.assetId, { environmentId: 'env', info: audioInfo() });
  let project = (await f.call('', { audioTrack: { source, sourceInfo: { duration: 9999, filename: 'forged.wav', revision: audioRevision }, trimStart: 1, trimEnd: 7, offset: 2, fadeIn: 1, fadeOut: 2 } })).data;
  assert.deepEqual(project.audioTrack.sourceInfo, audioInfo()); assert.equal(f.audioProbes.length, 1);
  assert.equal(project.audioTrack.volumeDb, -12); assert.equal(project.audioTrack.originalVolumeDb, 0);
  f.audioAssets.clear();
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, audioTrack: { ...project.audioTrack, volumeDb: -24, originalVolumeDb: -6, sourceInfo: { ...project.audioTrack.sourceInfo, url: 'https://forged.example/' } } })).data;
  assert.deepEqual(project.audioTrack.sourceInfo, audioInfo()); assert.equal(f.audioProbes.length, 1, 'Changing settings reuses its trusted source revision while offline.');
  const saved = structuredClone(project.audioTrack); await f.restart(); project = (await f.call('/' + project.id)).data;
  assert.deepEqual(project.audioTrack, saved);
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, name: 'Retitled' })).data;
  assert.deepEqual(project.audioTrack, saved, 'Omitted soundtrack leaves the saved track intact.');
  assert.ok(f.service.referencedAssetIds().has('music'));
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, audioTrack: null })).data;
  assert.equal(project.audioTrack, null); assert.equal(f.service.referencedAssetIds().has('music'), false);
});

test('soundtrack revisions, source ownership and duration validation fail atomically', async t => {
  const f = await fixture(t), source = { kind: 'upload', uploadId: 'uploaded' };
  f.audioAssets.set(source.uploadId, { environmentId: 'env', info: audioInfo() });
  const project = (await f.call('', { audioTrack: { source } })).data;
  const save = audioTrack => f.call(`/${project.id}/save`, { revision: project.revision, name: 'Must not persist', audioTrack });
  await assert.rejects(save({ source, sourceInfo: { revision: nextAudioRevision } }), { statusCode: 409 });
  const beforeProbe = f.audioProbes.length;
  await assert.rejects(save({ source, sourceInfo: { revision: 'forged' } }), { statusCode: 400 });
  assert.equal(f.audioProbes.length, beforeProbe, 'Malformed pins fail before source access.');
  await assert.rejects(save({ source, trimStart: 9, fadeIn: 1, fadeOut: 1 }), { statusCode: 400 });
  await assert.rejects(save({ source, trimEnd: 11 }), { statusCode: 400 });
  f.audioAssets.set('foreign', { environmentId: 'other', info: audioInfo() });
  await assert.rejects(save({ source: { kind: 'asset', assetId: 'foreign' } }), { statusCode: 404 });
  await assert.rejects(f.call(`/${project.id}/save`, { revision: project.revision, audioTrack: null }, 'POST', 'other'), { statusCode: 404 });
  assert.deepEqual((await f.call('/' + project.id)).data, project);
  const changed = (await f.call(`/${project.id}/save`, { revision: project.revision, audioTrack: { ...project.audioTrack, volumeDb: -9 } })).data;
  const probes = f.audioProbes.length;
  await assert.rejects(f.call(`/${project.id}/save`, { revision: project.revision, audioTrack: { source: { kind: 'asset', assetId: 'foreign' } } }), { statusCode: 409 });
  assert.equal(f.audioProbes.length, probes, 'Stale project revisions fail before source access.');
  assert.equal((await f.call('/' + project.id)).data.revision, changed.revision);
});

test('unverified audio source revisions cannot become persisted project metadata', async t => {
  const f = await fixture(t), source = { kind: 'asset', assetId: 'music' };
  for (const revision of ['audio-v1', 'a'.repeat(63), 'g'.repeat(64), 'A'.repeat(64)]) {
    f.audioAssets.set(source.assetId, { environmentId: 'env', info: audioInfo({ revision }) });
    await assert.rejects(f.call('', { audioTrack: { source } }), { statusCode: 502 });
    assert.deepEqual((await f.call()).data.items, [], 'Invalid source metadata cannot commit a project.');
  }
  assert.deepEqual(await readdir(f.directory), []);
});

test('sequence and upscale exports pin their soundtrack while single-clip exports preserve source audio', async t => {
  const f = await fixture(t, { validateUpscale: async () => ({ mode: 'native', scale: 2 }) }), source = { kind: 'asset', assetId: 'music' };
  f.audioAssets.set('music', { environmentId: 'env', info: audioInfo() }); f.records.set('video', doneJob('video'));
  let project = (await f.call('', { timeline: [timelineClip('clip', 'video')], audioTrack: { source, volumeDb: -18, fadeOut: 1 } })).data;
  for (const more of [{}, { upscale: { mode: 'native' } }]) {
    await f.call(`/${project.id}/export`, { revision: project.revision, ...more }); project = await settled(f, project.id);
    assert.deepEqual(f.exports.at(-1).audioTrack, project.audioTrack); assert.deepEqual(project.exports.at(-1).audioTrack, project.audioTrack);
    assert.deepEqual(f.audioProbes.at(-1), { source, sourceRevision: audioRevision });
  }
  await f.call(`/${project.id}/export`, { revision: project.revision, target: 'clip', source: { kind: 'job', promptId: 'video', fileIndex: 0 } }); project = await settled(f, project.id);
  assert.equal(Object.hasOwn(f.exports.at(-1), 'audioTrack'), false); assert.equal(Object.hasOwn(project.exports.at(-1), 'audioTrack'), false);
  const before = structuredClone(project), exportCount = f.exports.length;
  f.audioAssets.get('music').info.revision = nextAudioRevision;
  await assert.rejects(f.call(`/${project.id}/export`, { revision: project.revision }), { statusCode: 409 });
  assert.deepEqual((await f.call('/' + project.id)).data, before); assert.equal(f.exports.length, exportCount);
  project = (await f.call(`/${project.id}/save`, { revision: project.revision, audioTrack: null })).data;
  assert.ok(f.service.referencedAssetIds().has('music'), 'Historical exports retain the soundtrack identity they used.');
});

test('WebP soundtrack rejection does not reserve an export or inspect its audio source', async t => {
  const f = await fixture(t), source = { kind: 'asset', assetId: 'music' };
  f.audioAssets.set(source.assetId, { environmentId: 'env', info: audioInfo() }); f.records.set('video', doneJob('video'));
  const project = (await f.call('', { timeline: [timelineClip('clip', 'video')], audioTrack: { source } })).data;
  const stored = await readFile(join(f.directory, project.id + '.json'), 'utf8'), probes = f.audioProbes.length;
  for (let count = 0; count < 33; count++) {
    await assert.rejects(f.call(`/${project.id}/export`, { revision: project.revision, format: 'webp' }), error => error.statusCode === 400 && /cannot contain audio/.test(error.message));
  }
  assert.deepEqual((await f.call('/' + project.id)).data, project);
  assert.equal(await readFile(join(f.directory, project.id + '.json'), 'utf8'), stored);
  assert.equal(f.audioProbes.length, probes); assert.equal(f.exports.length, 0);
  await f.call(`/${project.id}/export`, { revision: project.revision, format: 'webp', target: 'clip', source: { kind: 'job', promptId: 'video', fileIndex: 0 } });
  const completed = await settled(f, project.id);
  assert.equal(completed.exports.length, 1); assert.equal(completed.exports[0].status, 'complete');
  assert.equal(Object.hasOwn(f.exports[0], 'audioTrack'), false, 'Single-clip WebP still omits the project soundtrack.');
  assert.equal(f.audioProbes.length, probes);
});

test('active exports block soundtrack edits until their exact export completes', async t => {
  const f = await fixture(t), source = { kind: 'asset', assetId: 'music' };
  f.audioAssets.set('music', { environmentId: 'env', info: audioInfo() }); f.records.set('video', doneJob('video'));
  let project = (await f.call('', { timeline: [timelineClip('clip', 'video')], audioTrack: { source } })).data;
  let finish; f.waitExport(() => new Promise(resolve => { finish = resolve; }));
  project = (await f.call(`/${project.id}/export`, { revision: project.revision })).data;
  while (!finish) await new Promise(resolve => setTimeout(resolve, 2));
  await assert.rejects(f.call(`/${project.id}/save`, { revision: project.revision, audioTrack: null }), { statusCode: 409 });
  assert.equal((await f.call('/' + project.id)).data.audioTrack.source.assetId, 'music');
  finish(); await settled(f, project.id);
});

test('legacy projects have no soundtrack and corrupt persisted audio settings are preserved for recovery', async t => {
  const f = await fixture(t), project = (await f.call('', {})).data, filename = join(f.directory, project.id + '.json');
  assert.equal(project.audioTrack, null);
  let stored = JSON.parse(await readFile(filename, 'utf8')); delete stored.audioTrack; await writeFile(filename, JSON.stringify(stored));
  await f.restart(); assert.equal((await f.call('/' + project.id)).data.audioTrack, null);
  stored.audioTrack = { source: { kind: 'asset', assetId: 'music' }, sourceInfo: audioInfo(), fadeIn: 8, fadeOut: 8 };
  const invalid = JSON.stringify(stored); await writeFile(filename, invalid);
  await assert.rejects(f.restart(), { statusCode: 503 }); assert.equal(await readFile(filename, 'utf8'), invalid);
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

test('native-padded generation preserves its planned visible trim and continues from that endpoint', async t => {
  const f = await fixture(t), created = (await f.call('', { scenes: [scene('first', { trimEnd: 1.5 }), scene('next', { continuation: { sceneId: 'first' } })] })).data;
  await f.call(`/${created.id}/generate`, { revision: created.revision, sceneIds: ['first', 'next'] });
  const result = await settled(f, created.id);
  assert.equal(result.run.status, 'complete'); assert.equal(result.scenes[0].trimEnd, 1.5);
  assert.equal(f.frames[0].time, 1.5 - 1 / 24); assert.equal(result.scenes[1].candidates[0].continuation.trimEnd, 1.5);
  const bad = (await f.call('', { scenes: [scene('too-short', { settings: { ...draft, frames: 24 }, trimEnd: 1.5 })] })).data;
  await f.call(`/${bad.id}/generate`, { revision: bad.revision, sceneIds: ['too-short'] });
  const rejected = await settled(f, bad.id);
  assert.equal(rejected.run.status, 'failed'); assert.match(rejected.run.error, /trim range exceeds/);
  assert.equal(f.submissions.length, 2);
});

test('H3 reference continuity guides displayed endpoints and preserves cut composition across execution environments', async t => {
  const jobs = new Map(), submitted = [], copies = [], imports = []; let serial = 0;
  const f = await fixture(t, {
    async generate(env, { settings }) {
      const id = 'guided-' + ++serial, job = doneJob(id, { environmentId: env, settings: structuredClone(settings) });
      jobs.set(id, job); submitted.push(structuredClone(settings)); return { job, settings };
    },
    async getJob(env, id) { const job = jobs.get(id); assert.equal(job.environmentId, env); return structuredClone(job); },
    sources: {
      async source(env, body) { imports.push({ env, body }); return { id: 'boundary-' + imports.length }; },
      async clone(owner, id, target) { copies.push({ owner, id, target }); return { id: 'copied-' + id }; },
    },
  });
  const ref = { ...draft, recipeId: 'minimax-h3-ref2va', mode: 'reference', frames: 124, fps: 24, steps: 4,
    referenceSourceIds: ['cast', 'location'], samplingProfileId: 'lightx2v-ref2va-4step' };
  const created = (await f.call('', { scenes: [
    scene('first', { settings: { ...ref, guideSourceId: 'opening-first' }, trimEnd: 1.5 }),
    scene('cut', { settings: { ...ref, guideSourceId: 'opening-cut' }, trimEnd: 1.5, continuation: { sceneId: 'first', target: 'reference' } }),
    scene('continue', { settings: { ...ref, guideSourceId: 'opening-continue' }, trimEnd: 1.5, continuation: { sceneId: 'cut', target: 'guide' } }),
  ] })).data;
  await f.call('/' + created.id + '/generate', { revision: created.revision, executionEnvironmentId: 'other', sceneIds: ['first', 'cut', 'continue'] });
  const finished = await settled(f, created.id);
  assert.equal(finished.run.status, 'complete'); assert.equal(submitted.length, 3);
  assert.ok(submitted.every(settings => settings.mode === 'reference' && settings.sourceId === undefined && settings.steps === 4));
  assert.deepEqual(submitted[0].referenceSourceIds, ['copied-cast', 'copied-location']);
  assert.equal(submitted[0].guideSourceId, 'copied-opening-first');
  assert.deepEqual(submitted[1].referenceSourceIds, ['copied-cast', 'copied-location', 'boundary-1']);
  assert.equal(submitted[1].guideSourceId, 'copied-opening-cut'); assert.match(submitted[1].prompt, /<Picture 3> is the preceding shot's last displayed frame/);
  assert.equal(submitted[2].guideSourceId, 'boundary-2'); assert.deepEqual(submitted[2].referenceSourceIds, ['copied-cast', 'copied-location']);
  assert.deepEqual(f.frames.map(frame => [frame.promptId, frame.time]), [['guided-1', 1.5 - 1 / 24], ['guided-2', 1.5 - 1 / 24]]);
  assert.ok(imports.every(item => item.env === 'other')); assert.ok(!copies.some(item => item.id.startsWith('boundary-')));
  assert.deepEqual(finished.scenes[1].continuation, { sceneId: 'first', candidateId: 'guided-1', target: 'reference' });
  assert.equal(finished.scenes[1].candidates[0].continuation.boundarySourceId, 'boundary-1');
  assert.equal(finished.scenes[2].candidates[0].continuation.target, 'guide');
  const changed = structuredClone(finished.scenes); changed[0].trimEnd = 1;
  const saved = (await f.call('/' + created.id + '/save', { revision: finished.revision, scenes: changed })).data;
  assert.equal(saved.scenes[1].staleContinuation, true); assert.equal(saved.scenes[0].settings.guideSourceId, 'opening-first');
  await assert.rejects(f.call('', { scenes: [scene('first'), scene('bad', { continuation: { sceneId: 'first', target: 'guide' } })] }), { statusCode: 400 });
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

test('asynchronous export completion keeps its request timestamp when media supplies a later creation time', async t => {
  let begin, release, mediaCreatedAt;
  const started = new Promise(resolve => { begin = resolve; }), gate = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, { media: {
    async probe() { return { duration: 2, width: 640, height: 384, fps: 24 }; },
    async export(_, value) {
      begin(); await gate;
      return { id: value.exportId, url: '/api/comfy/export/' + value.exportId, duration: 2, createdAt: mediaCreatedAt };
    },
  } });
  f.records.set('good', doneJob('good'));
  const project = (await f.call('', { timeline: [timelineClip('clip-first', 'good')] })).data;
  const response = await f.call(`/${project.id}/export`, { revision: project.revision }); await started;
  const requestCreatedAt = response.data.exports[0].createdAt;
  assert.equal(response.data.exports[0].status, 'exporting');
  mediaCreatedAt = new Date(Date.parse(requestCreatedAt) + 1000).toISOString(); release();
  const done = (await settled(f, project.id)).exports[0];
  assert.equal(done.status, 'complete'); assert.equal(done.createdAt, requestCreatedAt);
  assert.notEqual(done.createdAt, mediaCreatedAt); assert.ok(Date.parse(done.finishedAt) >= Date.parse(requestCreatedAt));
  await f.restart(); assert.equal((await f.call('/' + project.id)).data.exports[0].createdAt, requestCreatedAt);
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

test('a timed-out native status request retains ownership and recovers the same take without another submission', async t => {
  let disconnected = true, f;
  f = await fixture(t, { async getJob(env, id) {
    if (id === 'job-1' && disconnected) throw Object.assign(Error('The ComfyUI request timed out.'), { statusCode: 504 });
    assert.equal(env, 'env'); return structuredClone(f.records.get(id));
  } });
  f.setAuto(false);
  const project = (await f.call('', { scenes: [scene('first'), scene('second')] })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: ['first', 'second'] });
  const reconnecting = await observed(f, project.id, p => p.run?.phase === 'reconnecting');
  const take = reconnecting.scenes[0].candidates[0], runId = reconnecting.run.id;
  assert.equal(reconnecting.run.status, 'running'); assert.equal(reconnecting.run.currentPromptId, 'job-1');
  assert.match(reconnecting.run.connectionError, /request timed out/); assert.equal(reconnecting.run.error, null);
  assert.equal(take.status, 'queued'); assert.equal(take.runId, runId); assert.match(take.connectionError, /request timed out/);
  assert.equal(take.files.length, 0); assert.deepEqual(take.graph, { nodes: [] }); assert.equal(take.qualityReview, undefined);
  assert.equal(f.service.busy('env'), true); assert.equal(f.submissions.length, 1);
  await assert.rejects(f.call(`/${project.id}/generate`, { revision: reconnecting.revision, sceneIds: ['first'] }), { statusCode: 409 });
  await assert.rejects(f.call(`/${project.id}/save`, { revision: reconnecting.revision, name: 'Changed during reconnect' }), { statusCode: 409 });
  assert.equal(f.submissions.length, 1);
  f.records.set('job-1', doneJob('job-1', { settings: take.settings })); disconnected = false; f.setAuto(true);
  const final = await settled(f, project.id);
  assert.equal(final.run.id, runId); assert.equal(final.run.status, 'complete'); assert.equal(final.run.connectionError, null);
  assert.equal(final.run.error, null); assert.equal(final.scenes[0].candidates.length, 1);
  assert.equal(final.scenes[0].candidates[0].promptId, take.promptId);
  assert.deepEqual(final.scenes[0].candidates[0].settings, take.settings);
  assert.deepEqual(final.scenes[0].candidates[0].graph, take.graph);
  assert.equal(final.scenes[0].candidates[0].connectionError, undefined);
  assert.deepEqual(final.scenes.map(row => row.candidates[0].status), ['complete', 'complete']);
  assert.equal(f.submissions.length, 2, 'only the legitimately subsequent scene is submitted');
  assert.equal(final.runs.at(-1).id, runId); assert.equal(final.runs.at(-1).status, 'complete');
});

test('Stop remains targeted during reconnect and an unobserved cancellation keeps duplicate generation blocked', async t => {
  let disconnected = true, f;
  f = await fixture(t, { async getJob(env, id) {
    if (disconnected) throw Object.assign(Error('The ComfyUI request timed out.'), { statusCode: 504 });
    assert.equal(env, 'env'); return structuredClone(f.records.get(id));
  } });
  f.setAuto(false);
  const project = (await f.call('', { scenes: [scene('first'), scene('second')] })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: ['first', 'second'] });
  const reconnecting = await observed(f, project.id, p => p.run?.phase === 'reconnecting');
  const originalTake = reconnecting.scenes[0].candidates[0];
  const stopping = (await f.call(`/${project.id}/stop`, {})).data;
  assert.equal(stopping.run.status, 'stopping'); assert.deepEqual(f.canceled, ['job-1']);
  assert.equal(stopping.run.currentPromptId, 'job-1'); assert.equal(stopping.scenes[0].candidates[0].status, 'queued');
  assert.equal(f.service.busy('env'), true);
  await assert.rejects(f.call(`/${project.id}/generate`, { revision: stopping.revision, sceneIds: ['second'] }), { statusCode: 409 });
  disconnected = false;
  const final = await settled(f, project.id);
  assert.equal(final.run.status, 'canceled'); assert.equal(final.run.id, reconnecting.run.id);
  assert.equal(final.scenes[0].candidates[0].status, 'canceled');
  assert.deepEqual(final.scenes[0].candidates[0].settings, originalTake.settings);
  assert.deepEqual(final.scenes[0].candidates[0].graph, originalTake.graph);
  assert.equal(final.scenes[1].candidates.length, 0); assert.equal(f.submissions.length, 1);
  assert.deepEqual(final.scenes.map(row => row.settings), project.scenes.map(row => row.settings));
});

test('a real native failure after reconnect still fails the run and does not start later scenes', async t => {
  let disconnected = true, f;
  f = await fixture(t, { async getJob(env, id) {
    if (disconnected) throw Object.assign(Error('The ComfyUI request timed out.'), { statusCode: 504 });
    assert.equal(env, 'env'); return structuredClone(f.records.get(id));
  } });
  f.setAuto(false);
  const project = (await f.call('', { scenes: [scene('first'), scene('second')] })).data;
  await f.call(`/${project.id}/generate`, { revision: project.revision, sceneIds: ['first', 'second'] });
  const reconnecting = await observed(f, project.id, p => p.run?.phase === 'reconnecting');
  f.records.set('job-1', doneJob('job-1', { status: 'failed', error: 'The native sampler failed.', files: [] })); disconnected = false;
  const final = await settled(f, project.id);
  assert.equal(final.run.id, reconnecting.run.id); assert.equal(final.run.status, 'failed');
  assert.equal(final.run.error, 'The native sampler failed.'); assert.equal(final.run.connectionError, null);
  assert.equal(final.scenes[0].candidates[0].status, 'failed'); assert.equal(final.scenes[0].candidates[0].error, 'The native sampler failed.');
  assert.equal(final.scenes[1].candidates.length, 0); assert.equal(f.submissions.length, 1);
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

const upscaleRequest = { engine: 'ltx23', model: 'upscale.safetensors', vae: 'vae.safetensors', scale: 2 };
const verifiedUpscale = { ...upscaleRequest, modelRevision: 'verified-model' };
test('upscale exports use the current engine for validation and release while media keeps the project owner', async t => {
  const validations = [], releases = [], bindingChecks = [];
  const binding = { adapterId: 'comfy', environmentId: 'other', identity: 'current-installation' };
  const f = await fixture(t, {
    async validateUpscale(env, value) { validations.push(env); return verifiedUpscale; },
    async validateExecutionBinding(env, value) {
      bindingChecks.push(env);
      if (env !== 'other' || value && value.identity !== binding.identity) throw Object.assign(Error('Wrong installation'), { statusCode: 409 });
      return structuredClone(binding);
    },
    async releaseMemory(env) { releases.push(env); return { requested: true }; },
  });
  const source = { kind: 'asset', assetId: 'original-video' };
  f.assets.set(source.assetId, { environmentId: 'env', info: { duration: 2, width: 640, height: 384, fps: 24, revision: 'original-pin' } });
  let project = (await f.call('', { timeline: [] })).data;
  let began, finish;
  const entered = new Promise(resolve => began = resolve), gate = new Promise(resolve => finish = resolve);
  f.waitExport(async () => { began(); await gate; });
  const admission = await f.call(`/${project.id}/export`, { revision: project.revision, target: 'clip', source, upscale: upscaleRequest, executionEnvironmentId: 'other', executionBinding: binding });
  await entered;
  assert.equal(admission.data.environmentId, 'env'); assert.equal(admission.data.exports[0].executionEnvironmentId, 'other');
  assert.equal(f.service.busy('env'), false); assert.equal(f.service.busy('other'), true);
  assert.equal(f.exports[0].executionEnvironmentId, 'other'); assert.deepEqual(f.exports[0].executionBinding, binding);
  assert.deepEqual(f.exports[0].clips[0].source, source); assert.equal(f.exports[0].clips[0].sourceRevision, 'original-pin');
  finish(); project = await exportWithRelease(f, project.id);
  assert.equal(project.exports[0].status, 'complete'); assert.deepEqual(validations, ['other']); assert.deepEqual(releases, ['other']);
  assert.ok(bindingChecks.length >= 4 && bindingChecks.every(env => env === 'other'));
  await assert.rejects(f.call(`/${project.id}/export`, { revision: project.revision, target: 'clip', source, upscale: upscaleRequest, executionEnvironmentId: 'other', executionBinding: { ...binding, identity: 'old-installation' } }), /Wrong installation/);
  assert.equal((await f.call('/' + project.id)).data.exports.length, 1);
});
async function exportWithRelease(f, id) {
  for (let n = 0; n < 200; n++) {
    const project = (await f.call('/' + id)).data;
    if (project.exports.at(-1)?.memoryRelease) return project;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw Error('Export memory release did not settle.');
}

test('upscale sequence exports persist canonical settings, source pins and awaited progress without bumping the content revision', async t => {
  const validations = [], released = [];
  let f, begin, finish;
  const entered = new Promise(resolve => begin = resolve), gate = new Promise(resolve => finish = resolve);
  f = await fixture(t, {
    async validateUpscale(env, value) { validations.push({ env, value }); return verifiedUpscale; },
    async releaseMemory(env) {
      const saved = JSON.parse(await readFile(join(f.directory, project.id + '.json'), 'utf8'));
      released.push({ env, status: saved.exports.at(-1).status }); return { requested: true, reason: 'requested' };
    },
  });
  const source = { kind: 'asset', assetId: 'source-video' };
  f.assets.set(source.assetId, { environmentId: 'env', info: { duration: 3, width: 640, height: 384, fps: 24, revision: 'asset-v1' } });
  const project = (await f.call('', { scenes: [scene('planned')], timeline: [{ id: 'clip', source, trimStart: .25, trimEnd: 1.5 }] })).data;
  f.waitExport(async (_, value) => {
    await value.onProgress({ stage: 'upscaling', clipIndex: 0, frames: 30, completedFrames: 9, node: { value: 1, max: 4 }, path: 'private-file', injected: { hidden: true } });
    begin(); await gate;
  });
  const response = await f.call(`/${project.id}/export`, { revision: project.revision, upscale: upscaleRequest });
  await entered;
  const progressing = (await f.call('/' + project.id)).data;
  assert.equal(response.status, 202); assert.equal(progressing.revision, response.data.revision);
  assert.deepEqual(progressing.exports[0].progress, { stage: 'upscaling', clipIndex: 0, frames: 30, completedFrames: 9, node: { value: 1, max: 4 } });
  assert.deepEqual(JSON.parse(await readFile(join(f.directory, project.id + '.json'), 'utf8')).exports[0].progress, progressing.exports[0].progress);
  assert.deepEqual(validations, [{ env: 'env', value: upscaleRequest }]); assert.deepEqual(f.exports[0].upscale, verifiedUpscale);
  assert.deepEqual(f.exports[0].clips, [{ timelineId: 'clip', source, trimStart: .25, trimEnd: 1.5, sourceRevision: 'asset-v1' }]);
  assert.deepEqual(progressing.exports[0].params, {}); assert.equal(progressing.exports[0].target, 'sequence');
  finish(); const done = await exportWithRelease(f, project.id);
  assert.equal(done.exports[0].status, 'complete'); assert.deepEqual(done.exports[0].upscale, verifiedUpscale);
  assert.deepEqual(done.exports[0].clips, f.exports[0].clips); assert.deepEqual(done.scenes, project.scenes);
  assert.deepEqual(released, [{ env: 'env', status: 'complete' }]);
  await f.restart(); assert.deepEqual((await f.call('/' + project.id)).data.exports, done.exports);
});

test('an independently previewed asset clip can upscale with pinned revision and trims without timeline membership', async t => {
  let releases = 0;
  const f = await fixture(t, { async validateUpscale() { return verifiedUpscale; }, async releaseMemory() { releases++; return { requested: true }; } });
  const source = { kind: 'asset', assetId: 'independent-video' };
  f.assets.set(source.assetId, { environmentId: 'env', info: { duration: 4, width: 640, height: 384, fps: 24, revision: 'v1' } });
  const project = (await f.call('', { autoReleaseMemory: false, timeline: [] })).data;
  const snapshot = structuredClone(project.scenes);
  await f.call(`/${project.id}/export`, { revision: project.revision, target: 'clip', source, sourceRevision: 'v1', trimStart: 1, trimEnd: 2, upscale: upscaleRequest });
  const done = await settled(f, project.id);
  assert.equal(done.exports[0].target, 'clip'); assert.equal(done.exports[0].status, 'complete');
  assert.deepEqual(f.exports[0].clips, [{ source, sourceRevision: 'v1', trimStart: 1, trimEnd: 2 }]);
  assert.deepEqual(done.timeline, []); assert.deepEqual(done.clips, []); assert.deepEqual(done.scenes, snapshot);
  assert.equal(releases, 0); assert.equal(done.exports[0].memoryRelease, undefined);
  assert.ok(f.service.referencedAssetIds().has(source.assetId));
});

test('upscale format, settings and clip identity errors reject before creating an export record', async t => {
  let validationError, validations = 0;
  const f = await fixture(t, { async validateUpscale() { validations++; if (validationError) throw validationError; return verifiedUpscale; } });
  const project = (await f.call('', { timeline: [] })).data, source = { kind: 'asset', assetId: 'selected' };
  f.assets.set(source.assetId, { environmentId: 'env', info: { duration: 2, width: 640, height: 384, fps: 24, revision: 'v1' } });
  const call = more => f.call(`/${project.id}/export`, { revision: project.revision, target: 'clip', source, upscale: upscaleRequest, ...more });
  for (const body of [{ width: 1280 }, { height: 768 }, { fps: 24 }, { format: 'webm' }, { format: 'avi' }, { format: 'webp' }]) await assert.rejects(call(body), { statusCode: 400 });
  assert.equal(validations, 0);
  validationError = Object.assign(Error('Missing upscale model'), { statusCode: 409 });
  await assert.rejects(call({}), /Missing upscale model/); validationError = undefined;
  for (const body of [
    { target: 'other' }, { source: { kind: 'asset', assetId: '../outside' } }, { source: { kind: 'job', promptId: 'video', fileIndex: 0, path: 'private.mp4' } },
    { source: { kind: 'asset', assetId: 'selected', url: '/file' } }, { sourceRevision: '' }, { sourceRevision: 1 }, { sourceRevision: 'v2' },
    { trimStart: 2 }, { trimStart: .5, trimEnd: .25 }, { trimEnd: 3 }, { target: 'sequence' },
  ]) await assert.rejects(call(body), error => [400, 409].includes(error.statusCode));
  await assert.rejects(call({ source: { kind: 'asset', assetId: 'missing' } }), { statusCode: 404 });
  const unchanged = (await f.call('/' + project.id)).data;
  assert.equal(unchanged.revision, project.revision); assert.deepEqual(unchanged.exports, []); assert.deepEqual(f.exports, []);
  const unavailable = await fixture(t), another = (await unavailable.call('', {})).data;
  await assert.rejects(unavailable.call(`/${another.id}/export`, { revision: another.revision, upscale: upscaleRequest }), { statusCode: 503 });
  assert.deepEqual((await unavailable.call('/' + another.id)).data.exports, []);
});

test('export cancellation aborts only its matching project worker and persists canceled status', async t => {
  let releases = 0;
  const f = await fixture(t, { async validateUpscale() { return verifiedUpscale; }, async releaseMemory() { releases++; return { requested: true }; } });
  const signals = new Map();
  f.waitExport((signal, value) => new Promise((resolve, reject) => {
    signals.set(value.projectId, signal);
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }));
  const first = (await f.call('', {})).data, second = (await f.call('', {})).data;
  f.records.set('shared-source', doneJob('shared-source'));
  const body = project => ({ revision: project.revision, target: 'clip', source: { kind: 'job', promptId: 'shared-source', fileIndex: 0 }, upscale: upscaleRequest });
  const one = (await f.call(`/${first.id}/export`, body(first))).data, two = (await f.call(`/${second.id}/export`, body(second))).data;
  while (signals.size < 2) await new Promise(resolve => setTimeout(resolve, 2));
  const route = `/${first.id}/exports/${one.exports[0].id}/cancel`;
  await assert.rejects(f.call(route, undefined, 'GET'), { statusCode: 405 });
  await assert.rejects(f.call(`/${second.id}/exports/${one.exports[0].id}/cancel`, {}), { statusCode: 404 });
  await assert.rejects(f.call(route, {}, 'POST', 'other'), { statusCode: 404 });
  const canceled = await f.call(route, {}); assert.equal(canceled.status, 202);
  assert.equal(signals.get(first.id).aborted, true); assert.equal(signals.get(second.id).aborted, false);
  const done = await settled(f, first.id); assert.equal(done.exports[0].status, 'canceled'); assert.match(done.exports[0].error, /canceled/);
  assert.equal((await f.call('/' + second.id)).data.exports[0].status, 'exporting'); assert.equal(releases, 0); assert.deepEqual(f.canceled, []);
  await f.call(`/${second.id}/exports/${two.exports[0].id}/cancel`, {}); await settled(f, second.id);
  await f.call(route, {}); await f.restart(); assert.equal((await f.call('/' + first.id)).data.exports[0].status, 'canceled');
});

test('native cancellation and shutdown remain terminal without memory release while release failures preserve completed exports', async t => {
  let releases = 0;
  const f = await fixture(t, { async validateUpscale() { return verifiedUpscale; }, async releaseMemory() { releases++; throw Error('Release unavailable'); } });
  const source = { kind: 'asset', assetId: 'clip' };
  f.assets.set(source.assetId, { environmentId: 'env', info: { duration: 2, width: 640, height: 384, fps: 24, revision: 'v1' } });
  let project = (await f.call('', { timeline: [] })).data;
  const body = () => ({ revision: project.revision, target: 'clip', source, upscale: upscaleRequest });
  f.waitExport(async () => { throw Object.assign(Error('Native window canceled'), { statusCode: 499 }); });
  await f.call(`/${project.id}/export`, body()); project = await settled(f, project.id);
  assert.equal(project.exports.at(-1).status, 'canceled'); assert.equal(releases, 0);
  f.waitExport(async () => { throw Error('Native window failed'); });
  await f.call(`/${project.id}/export`, body()); project = await settled(f, project.id);
  assert.equal(project.exports.at(-1).status, 'failed'); assert.equal(releases, 0);
  f.waitExport(null); await f.call(`/${project.id}/export`, body()); project = await exportWithRelease(f, project.id);
  assert.equal(project.exports.at(-1).status, 'complete'); assert.equal(releases, 1);
  assert.deepEqual(project.exports.at(-1).memoryRelease, { requested: false, reason: 'error', error: 'Release unavailable' });
  f.waitExport(signal => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })));
  await f.call(`/${project.id}/export`, body()); while (f.exports.length < 4) await new Promise(resolve => setTimeout(resolve, 2));
  await f.restart(); const restored = (await f.call('/' + project.id)).data;
  assert.equal(restored.exports.at(-1).status, 'interrupted'); assert.equal(releases, 1);
});
