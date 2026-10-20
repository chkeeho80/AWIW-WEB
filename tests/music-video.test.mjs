import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMusicVideo, allocateMusicVideoScenes } from '../backend/music-video.mjs';
import { inspectVideoCatalog } from '../backend/comfy-video-workflow.mjs';
import { h3FixtureSchemas } from './helpers/comfy-video-h3-fixture.mjs';

const copy = value => structuredClone(value);
const selectedTakeForTest = scene => scene.candidates.find(take => take.promptId === scene.selectedCandidateId);
const settings = { recipeId: 'minimax-h3', mode: 'text', prompt: '', negativePrompt: '', width: 640, height: 384,
  frames: 243, fps: 24, steps: 4, cfg: 1, seed: 0, memoryMode: 'balanced', models: { primary: 'installed.safetensors' }, loras: [],
  samplingProfileId: 'lightx2v-4step-v1.2', output: { folder: 'AWIW/MusicVideo/Test', embedWorkflow: true, format: 'mp4' }, generateAudio: false };
const recipe = { id: 'minimax-h3', available: true, defaults: settings, limits: { frames: { min: 124, max: 362, step: 17, offset: 5 } } };

async function fixture(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-music-video-')); t.after(() => rm(directory, { recursive: true, force: true }));
  const calls = [], projects = new Map(); let sequence = 0, hold = options.hold === true, failedExport = options.failedExport === true, nextProjectRead = null;
  let source = { assetId: 'song_1', name: 'Recorded song', duration: 12, revision: 'a'.repeat(64), url: '/api/gallery/images/song_1/original',
    lyrics: '[Verse]\n오늘의 노래를 불러', style: 'Warm acoustic pop, 90 BPM', settings: { recipeId: 'ace-step-1.5', seed: 12 }, ...options.source };
  const projectDto = value => copy(value);
  const videoProjects = {
    async createMusicVideo(environmentId, body, musicVideo) {
      calls.push(['create', environmentId, copy(body), copy(musicVideo)]);
      const project = { ...copy(body), id: `project_${++sequence}`, environmentId, revision: 1,
        musicVideo: copy(musicVideo), timeline: [], exports: [], run: null, scenes: body.scenes.map(scene => ({ ...copy(scene), candidates: [], selectedCandidateId: null })) };
      if (options.emptyOptionalSources) for (const scene of project.scenes) Object.assign(scene.settings, { sourceId: '', lastSourceId: '', guideSourceId: '' });
      projects.set(project.id, project); return projectDto(project);
    },
    async setMusicVideoMetadata(environmentId, id, body) { const value = projects.get(id); assert.equal(value.revision, body.revision); value.musicVideo = copy(body.musicVideo); value.revision++; return projectDto(value); },
    async get(environmentId, id) {
      const value = projects.get(id); if (!value || value.environmentId !== environmentId) throw Object.assign(new Error('Not found'), { statusCode: 404 });
      if (!hold && value.run?.status === 'running' && ++value.run.polls >= 2) {
        for (const scene of value.scenes) for (const take of scene.candidates.filter(item => item.runId === value.run.id)) { take.status = 'complete'; take.files = [{ filename: take.promptId + '.mp4', url: '/test-only/' + take.promptId + '.mp4', mimeType: 'video/mp4' }]; }
        value.run.status = 'complete'; value.revision++;
      }
      if (!hold) for (const exported of value.exports) if (exported.status === 'exporting' && ++exported.polls >= 2) {
        exported.status = 'complete'; exported.saveStatus = failedExport ? 'failed' : 'saved'; exported.saveError = failedExport ? 'Output folder unavailable' : undefined;
        exported.assetId = failedExport ? undefined : 'video_asset_1'; exported.url = '/test-only/music-video.mp4'; value.revision++;
      }
      const result = projectDto(value), gate = nextProjectRead; nextProjectRead = null;
      if (gate) { gate.enter(); await gate.wait; }
      return result;
    },
    async save(environmentId, id, body) {
      const value = projects.get(id); assert.equal(value.environmentId, environmentId); assert.equal(value.revision, body.revision); calls.push(['save', id, copy(body)]);
      if (body.scenes) value.scenes = body.scenes.map(scene => ({ ...copy(scene), candidates: copy(value.scenes.find(row => row.id === scene.id)?.candidates || []) }));
      if (options.emptyOptionalSources) for (const scene of value.scenes) for (const key of ['sourceId', 'lastSourceId', 'guideSourceId']) scene.settings[key] ??= '';
      for (const key of ['timeline', 'audioTrack', 'name']) if (body[key] !== undefined) value[key] = copy(body[key]);
      value.revision++; return projectDto(value);
    },
    async generate(environmentId, id, body) {
      const value = projects.get(id); assert.equal(value.revision, body.revision); if (['running', 'stopping'].includes(value.run?.status)) throw new Error('Duplicate native submission');
      calls.push(['generate', id, copy(body)]); const runId = `run_${++sequence}`;
      value.run = { id: runId, status: 'running', sceneIds: body.sceneIds, currentSceneId: body.sceneIds[0], phase: 'generating', polls: 0 };
      for (const scene of value.scenes.filter(scene => body.sceneIds.includes(scene.id))) {
        const take = { promptId: `prompt_${++sequence}`, environmentId, runId, settings: { ...copy(scene.settings), seed: 138 }, status: 'running', files: [] };
        if (options.emptyOptionalSources) for (const key of ['sourceId', 'lastSourceId', 'guideSourceId']) if (take.settings[key] === '') delete take.settings[key];
        scene.candidates.push(take); scene.selectedCandidateId = take.promptId;
      }
      value.revision++; return projectDto(value);
    },
    async stop(environmentId, id) { const value = projects.get(id); calls.push(['stop', id]); value.run.status = 'canceled'; value.revision++; return projectDto(value); },
    async exportProject(environmentId, id, body) {
      const value = projects.get(id); assert.equal(value.revision, body.revision); calls.push(['export', id, copy(body)]);
      const previous = value.exports.find(item => item.status === 'complete' && item.saveStatus === 'saved' && JSON.stringify(item.clips) === JSON.stringify(value.timeline)); if (previous) return projectDto(value);
      value.exports.push({ id: `export_${++sequence}`, status: 'exporting', polls: 0, clips: copy(value.timeline) }); value.revision++; return projectDto(value);
    },
    async cancelExport(environmentId, id, exportId) { calls.push(['cancelExport', exportId]); const value = projects.get(id); value.exports.find(item => item.id === exportId).status = 'canceled'; return projectDto(value); },
  };
  const planner = { status: () => ({ ready: true, textModelId: 'local-writer', models: [{ id: 'local-writer', installed: true }] }),
    async plan(input, { signal, onProgress } = {}) { calls.push(['plan', copy(input)]); await onProgress?.({ completedScenes: 0, totalScenes: input.scenes.length });
      if (options.planWait) await new Promise((resolve, reject) => { if (signal.aborted) return reject(new Error('Stopped writer')); signal.addEventListener('abort', () => reject(new Error('Stopped writer')), { once: true }); });
      return { modelId: 'local-writer', scenes: input.scenes.map((scene, index) => ({ ...scene, prompt: `A distinct moving visual scene ${index + 1} with a clear action.`, lyricInspiration: input.source.lyrics })) }; } };
  const args = { directory, videoProjects, videoCatalog: async () => ({ recipes: options.recipes || [recipe] }), videoPreflight: async (id, body) => { calls.push(['preflight', id, copy(body)]); const admitted = copy(body.settings);
      if (options.normalizeSettings) { if (!admitted.sourceId) delete admitted.sourceId; if (!admitted.lastSourceId) delete admitted.lastSourceId; admitted.output.embedWorkflow = true; }
      return { settings: admitted }; },
    inspectMusicAsset: async () => copy(source), planner, pollMs: 1, onActivity: value => options.onActivity?.(value) };
  const service = await createMusicVideo(args); t.after(() => service.close());
  const create = body => service.create({ assetId: 'song_1', environmentId: 'env_1', settings: copy(settings), ...body });
  async function planned(body) { const work = await create(body); const preview = await service.plan(work.id, { revision: work.revision, preview: true, modelId: 'local-writer' });
    return service.save(work.id, { revision: preview.revision, plan: preview.plan }); }
  async function terminal(id) { for (let attempt = 0; attempt < 1000; attempt++) { const result = await service.get(id); if (!service.busy()) return result; await new Promise(resolve => setTimeout(resolve, 1)); } throw new Error('Test operation did not settle'); }
  const pauseNextProjectRead = () => { let enter, release; const entered = new Promise(resolve => { enter = resolve; }), wait = new Promise(resolve => { release = resolve; }); nextProjectRead = { enter, wait }; return { entered, release }; };
  return { service, args, create, planned, terminal, calls, projects, directory, pauseNextProjectRead, setHold: value => { hold = value; }, setFailedExport: value => { failedExport = value; }, setSource: value => { source = value; }, source: () => source };
}

test('whole-song timing uses native lattice ceiling then exact displayed trims', () => {
  const scenes = allocateMusicVideoScenes({ duration: 12, settings, recipe });
  assert.equal(scenes.length, 2); assert.deepEqual(scenes.map(scene => [scene.start, scene.end, scene.duration, scene.frames]), [[0, 6, 6, 158], [6, 12, 6, 158]]);
  const fractional = allocateMusicVideoScenes({ duration: 12.003, settings, recipe }); assert.equal(fractional.at(-1).end, 12.003);
  assert.ok(Math.abs(fractional.reduce((sum, scene) => sum + scene.duration, 0) - 12.003) < 1e-9);
  const short = allocateMusicVideoScenes({ duration: 2, settings, recipe }); assert.equal(short[0].duration, 2); assert.equal(short[0].frames, 124);
});

test('model limits are authoritative and overly many scenes fail before writing', () => {
  assert.throws(() => allocateMusicVideoScenes({ duration: 1000, settings: { ...settings, frames: 124 }, recipe }), /96-scene limit/);
  assert.throws(() => allocateMusicVideoScenes({ duration: 12, settings: { ...settings, frames: 241 }, recipe }), /aligned/);
});

for (const row of [
  { id: 'wan22-i2v', fps: 16, min: 1, step: 4, offset: 1 },
  { id: 'ltx23', fps: 24, min: 1, step: 8, offset: 1 },
  { id: 'minimax-h3', fps: 24, min: 124, step: 17, offset: 5 },
]) test(`${row.id}: full song allocation follows its actual catalog frame grid and default FPS`, () => {
  const model = inspectVideoCatalog({ schemas: h3FixtureSchemas() }).recipes.find(item => item.id === row.id), duration = 60.024;
  assert.equal(model.available, true); assert.equal(model.defaults.fps, row.fps);
  const bounds = model.limits.frames;
  assert.equal(bounds.min, row.min); assert.equal(bounds.step, row.step); assert.equal(bounds.offset, row.offset);
  const scenes = allocateMusicVideoScenes({ duration, settings: model.defaults, recipe: model });
  assert.equal(scenes[0].start, 0); assert.equal(scenes.at(-1).end, duration);
  assert.ok(Math.abs(scenes.reduce((sum, scene) => sum + scene.duration, 0) - duration) < 1e-9);
  for (const [index, scene] of scenes.entries()) {
    assert.ok(scene.duration > 0); assert.equal(scene.end - scene.start, scene.duration);
    if (index) assert.equal(scene.start, scenes[index - 1].end);
    assert.ok(scene.frames >= bounds.min && scene.frames <= bounds.max);
    assert.equal((scene.frames - bounds.offset) % bounds.step, 0);
    assert.ok(scene.frames / model.defaults.fps >= scene.duration - 1e-9, 'Native generation must cover the complete visible trim.');
    const minimumFrames = Math.ceil(scene.duration * model.defaults.fps - 1e-7);
    const nativeCeiling = Math.max(bounds.min, bounds.offset + Math.ceil((minimumFrames - bounds.offset) / bounds.step - 1e-9) * bounds.step);
    assert.equal(scene.frames, nativeCeiling, 'Use the smallest permitted native frame count that covers this scene, without shortening the song.');
  }
});

test('only inspected audio metadata becomes the immutable source and native clip audio is disabled', async t => {
  const f = await fixture(t); const work = await f.create({ settings: { ...settings, generateAudio: true } });
  assert.equal(work.source.lyrics, f.source().lyrics); assert.equal(work.source.settings.recipeId, 'ace-step-1.5'); assert.equal(work.settings.generateAudio, false);
  await assert.rejects(f.create({ source: { duration: 900 } }), /Choose a song/);
  await assert.rejects(f.service.save(work.id, { revision: work.revision, source: { lyrics: 'replace' } }), /editable/);
});

test('plan preview is separate from applied work and generation requires explicit application', async t => {
  const f = await fixture(t), work = await f.create(); const preview = await f.service.plan(work.id, { revision: work.revision, preview: true });
  assert.equal((await f.service.get(work.id)).plan, null); assert.equal(preview.plan.scenes.length, 2);
  await assert.rejects(f.service.generate(work.id, { revision: preview.revision }), /Apply a scene plan/);
  const applied = await f.service.save(work.id, { revision: preview.revision, plan: preview.plan }); assert.equal(applied.plan.scenes[0].frames, 158);
  assert.equal(f.calls.filter(call => call[0] === 'plan').length, 1); assert.equal(f.calls.filter(call => call[0] === 'generate').length, 0);
});

test('one-click production writes, applies, generates and saves the whole immutable song', async t => {
  const f = await fixture(t), work = await f.create();
  const accepted = await f.service.handle({ method: 'POST', path: `/api/music-video/works/${work.id}/produce`, body: { revision: work.revision, modelId: 'local-writer' } });
  assert.equal(accepted.status, 202); assert.equal(accepted.data.id, work.id);
  const result = await f.terminal(work.id);
  assert.equal(result.execution.status, 'saved'); assert.equal(result.previewPlan, null); assert.equal(result.plan.scenes.length, 2);
  assert.equal(result.plan.scenes.at(-1).end, f.source().duration); assert.equal(result.execution.exports[0].assetId, 'video_asset_1');
  assert.equal(f.calls.filter(call => call[0] === 'plan').length, 1); assert.equal(f.calls.filter(call => call[0] === 'generate').length, 1);
  const source = f.calls.find(call => call[0] === 'plan')[1].source;
  assert.equal(source.lyrics, work.source.lyrics); assert.equal(source.style, work.source.style); assert.equal(source.settings.recipeId, 'ace-step-1.5');
  const project = f.calls.find(call => call[0] === 'create')[2]; assert.equal(project.audioTrack.trimEnd, source.duration);
  assert.ok(project.scenes.every(scene => scene.settings.generateAudio === false));
});

test('selected presentation survives planning, native generation, assembly metadata and restart', async t => {
  const f = await fixture(t), presentation = { mode: 'performance', act: 'group', gender: 'male', memberCount: 5 };
  const work = await f.create({ presentation }); assert.deepEqual(work.presentation, presentation);
  await f.service.produce(work.id, { revision: work.revision }); const result = await f.terminal(work.id);
  assert.equal(result.execution.status, 'saved'); assert.deepEqual(result.plan.presentation, presentation);
  assert.deepEqual(f.calls.find(call => call[0] === 'plan')[1].presentation, presentation);
  const creation = f.calls.find(call => call[0] === 'create'); assert.deepEqual(creation[3].presentation, presentation);
  assert.ok(creation[2].scenes.every(scene => /exactly 5 adult male performers/.test(scene.settings.prompt)));
  assert.ok(creation[2].scenes.every(scene => scene.settings.prompt.endsWith(result.plan.scenes.find(row => row.id === scene.id).prompt)));
  await f.service.close(); const reopened = await createMusicVideo(f.args); t.after(() => reopened.close());
  const restored = await reopened.get(work.id); assert.deepEqual(restored.presentation, presentation); assert.equal(restored.planStale, false); assert.equal(restored.execution.status, 'saved');
});

test('Ref2VA performance keeps actual ordered image conditioning and native picture tags for every scene', async t => {
  const f = await fixture(t, { recipes: [{ ...recipe, id: 'minimax-h3-ref2va' }] });
  const referenceSourceIds = ['reference_a', 'reference_b'], presentation = { mode: 'performance', act: 'group', gender: 'male', memberCount: 5 };
  const work = await f.create({ presentation, settings: { ...settings, recipeId: 'minimax-h3-ref2va', mode: 'reference', referenceSourceIds } });
  await f.service.produce(work.id, { revision: work.revision }); const result = await f.terminal(work.id);
  assert.equal(result.execution.status, 'saved'); assert.equal(f.calls.find(call => call[0] === 'plan')[1].referenceImageCount, 2);
  assert.equal(f.calls.find(call => call[0] === 'plan')[1].visualInput, 'reference');
  for (const scene of f.calls.find(call => call[0] === 'create')[2].scenes) {
    assert.deepEqual(scene.settings.referenceSourceIds, referenceSourceIds); assert.match(scene.settings.prompt, /<Picture 1>, <Picture 2>/);
    assert.ok(!scene.settings.prompt.includes('reference_a')); assert.ok(!scene.settings.prompt.includes('<Picture 3>'));
  }
});

test('starting-image production derives the writer visual input from actual saved model settings', async t => {
  const f = await fixture(t), work = await f.create({ settings: { ...settings, mode: 'image', sourceId: 'actual_starting_image' } });
  await f.service.produce(work.id, { revision: work.revision }); const result = await f.terminal(work.id);
  assert.equal(result.execution.status, 'saved'); assert.equal(f.calls.find(call => call[0] === 'plan')[1].visualInput, 'image');
  assert.ok(f.calls.find(call => call[0] === 'create')[2].scenes.every(scene => scene.settings.mode === 'image' && scene.settings.sourceId === 'actual_starting_image' && /actual starting frame/.test(scene.settings.prompt)));
});

test('issued native prefixes are server snapshots and remain reusable independently of later compiler wording', async t => {
  const f = await fixture(t), created = await f.create({ settings: { ...settings, mode: 'image', sourceId: 'starting_image' } });
  const preview = await f.service.plan(created.id, { revision: created.revision }); assert.match(preview.plan.scenes[0].nativePromptPrefix, /actual starting frame/);
  const editedPreview = copy(preview.plan); editedPreview.scenes[0].nativePromptPrefix = 'Unissued replacement direction.\n\n';
  const work = await f.service.save(created.id, { revision: preview.revision, plan: editedPreview });
  assert.equal(work.plan.scenes[0].nativePromptPrefix, preview.plan.scenes[0].nativePromptPrefix);
  await f.service.produce(work.id, { revision: work.revision }); const completed = await f.terminal(work.id); await f.service.close();
  const filename = join(f.directory, `${work.id}.json`), issued = JSON.parse(await readFile(filename, 'utf8')), project = f.projects.get(completed.videoProjectId);
  const oldPrefix = 'The direction issued by the previous compiler.\n\n';
  for (const scene of issued.plan.scenes) {
    scene.nativePromptPrefix = oldPrefix;
    const recorded = project.scenes.find(row => row.id === scene.id); recorded.settings.prompt = oldPrefix + scene.prompt;
    selectedTakeForTest(recorded).settings.prompt = recorded.settings.prompt;
  }
  await writeFile(filename, JSON.stringify(issued)); const reopened = await createMusicVideo(f.args); t.after(() => reopened.close());
  let result = await reopened.get(work.id); assert.equal(result.execution.status, 'saved'); assert.ok(result.execution.exports[0].current);
  await reopened.produce(work.id, { revision: result.revision });
  for (let attempt = 0; attempt < 1000 && reopened.busy(); attempt++) await new Promise(resolve => setTimeout(resolve, 1));
  result = await reopened.get(work.id); assert.equal(result.execution.status, 'saved'); assert.equal(f.calls.filter(call => call[0] === 'generate').length, 1);
  const edited = await reopened.save(work.id, { revision: result.revision, scenes: [{ id: result.plan.scenes[0].id, prompt: 'A deliberately different authored movement.' }] });
  assert.equal(edited.execution.scenes[0].status, 'stale'); assert.equal(edited.execution.exports[0].current, false);
  assert.equal(edited.plan.scenes[0].nativePromptPrefix, oldPrefix);
});

test('legacy completed I2V presentation recovers only an evidenced prefix and still detects body or settings edits', async t => {
  const f = await fixture(t), presentation = { mode: 'performance', act: 'group', gender: 'female', memberCount: 3 };
  const work = await f.planned({ presentation, settings: { ...settings, mode: 'image', sourceId: 'starting_image' } });
  await f.service.produce(work.id, { revision: work.revision }); const completed = await f.terminal(work.id); await f.service.close();
  const filename = join(f.directory, `${work.id}.json`), legacy = JSON.parse(await readFile(filename, 'utf8')), project = f.projects.get(completed.videoProjectId);
  const oldPrefix = 'The recorded earlier group performance direction.\n\n';
  for (const scene of legacy.plan.scenes) {
    delete scene.nativePromptPrefix;
    const recorded = project.scenes.find(row => row.id === scene.id); recorded.settings.prompt = oldPrefix + scene.prompt;
    selectedTakeForTest(recorded).settings.prompt = recorded.settings.prompt;
  }
  await writeFile(filename, JSON.stringify(legacy)); const reopened = await createMusicVideo(f.args); t.after(() => reopened.close());
  let result = await reopened.get(work.id); assert.equal(result.execution.status, 'saved'); assert.equal(result.planStale, false);
  assert.equal(result.execution.exports[0].current, true); assert.ok(result.execution.scenes.every(scene => scene.status === 'complete'));
  assert.equal(Object.hasOwn(JSON.parse(await readFile(filename, 'utf8')).plan.scenes[0], 'nativePromptPrefix'), false, 'Reading a legacy work must not rewrite its saved authoring data.');
  result = await reopened.save(work.id, { revision: result.revision, scenes: [{ id: result.plan.scenes[0].id, prompt: 'A new user-authored action.' }] });
  assert.equal(result.execution.scenes[0].status, 'stale'); assert.equal(result.execution.exports[0].current, false);
  result = await reopened.save(work.id, { revision: result.revision, scenes: [{ id: work.plan.scenes[0].id, prompt: work.plan.scenes[0].prompt }], settings: { ...result.settings, width: 704 } });
  assert.equal(result.planStale, true); assert.ok(result.execution.scenes.every(scene => scene.status === 'stale'));
});

test('automatic legacy starting-image plans retain raw authored prompts before and after generation', async t => {
  const f = await fixture(t), work = await f.planned({ settings: { ...settings, mode: 'image', sourceId: 'starting_image' } }); await f.service.close();
  const filename = join(f.directory, `${work.id}.json`), legacy = JSON.parse(await readFile(filename, 'utf8'));
  delete legacy.presentation; for (const scene of legacy.plan.scenes) delete scene.nativePromptPrefix; await writeFile(filename, JSON.stringify(legacy));
  const reopened = await createMusicVideo(f.args); t.after(() => reopened.close()); let result = await reopened.get(work.id);
  assert.equal(result.planStale, false); await reopened.produce(work.id, { revision: result.revision });
  for (let attempt = 0; attempt < 1000 && reopened.busy(); attempt++) await new Promise(resolve => setTimeout(resolve, 1));
  result = await reopened.get(work.id); assert.equal(result.execution.status, 'saved');
  const native = f.calls.find(call => call[0] === 'create')[2].scenes;
  assert.ok(native.every(scene => scene.settings.prompt === result.plan.scenes.find(row => row.id === scene.id).prompt));
});

test('presentation edits invalidate the plan without altering the song and automatic production applies the new cast', async t => {
  const f = await fixture(t), work = await f.planned(), presentation = { mode: 'mixed', act: 'solo', gender: 'female', memberCount: 7 };
  const edited = await f.service.save(work.id, { revision: work.revision, presentation });
  assert.equal(edited.planStale, true); assert.deepEqual(edited.source, work.source); assert.deepEqual(edited.presentation, presentation);
  await f.service.produce(work.id, { revision: edited.revision }); const result = await f.terminal(work.id);
  assert.equal(result.execution.status, 'saved'); assert.equal(result.planStale, false);
  const scenes = f.calls.find(call => call[0] === 'create')[2].scenes;
  assert.match(scenes[0].settings.prompt, /one adult female solo singer/); assert.match(scenes[1].settings.prompt, /without visible singers or musical performers/);
  assert.ok(scenes.every(scene => !scene.settings.prompt.includes('exactly 7')));
  const same = await f.service.save(work.id, { revision: result.revision, presentation: { memberCount: 7, gender: 'female', act: 'solo', mode: 'mixed' } });
  assert.equal(same.planStale, false);
});

test('legacy automatic works retain their original plan and completed takes without requiring a new writer call', async t => {
  const f = await fixture(t), work = await f.planned(); await f.service.produce(work.id, { revision: work.revision }); const completed = await f.terminal(work.id);
  await f.service.close(); const filename = join(f.directory, `${work.id}.json`), legacy = JSON.parse(await readFile(filename, 'utf8'));
  delete legacy.presentation; delete legacy.plan.presentation; await writeFile(filename, JSON.stringify(legacy));
  const reopened = await createMusicVideo(f.args); t.after(() => reopened.close()); const restored = await reopened.get(work.id);
  assert.deepEqual(restored.presentation, { mode: 'auto', act: 'auto', gender: 'auto', memberCount: 4 }); assert.equal(restored.planStale, false);
  assert.equal(restored.execution.status, 'saved'); assert.deepEqual(restored.execution.scenes.map(scene => scene.promptId), completed.execution.scenes.map(scene => scene.promptId));
  assert.equal(f.calls.filter(call => call[0] === 'plan').length, 1);
});

test('one-click production preserves an applied edited plan and reuses all completed takes', async t => {
  const f = await fixture(t), work = await f.planned();
  const edited = await f.service.save(work.id, { revision: work.revision, scenes: [{ id: work.plan.scenes[0].id, prompt: 'A personally authored colorful stage transition.' }] });
  await f.service.produce(edited.id, { revision: edited.revision }); let result = await f.terminal(work.id);
  assert.equal(result.execution.status, 'saved'); assert.equal(result.plan.scenes[0].prompt, 'A personally authored colorful stage transition.');
  const jobs = result.execution.scenes.map(scene => scene.promptId), exportId = result.execution.exports[0].id;
  await f.service.produce(result.id, { revision: result.revision }); result = await f.terminal(work.id);
  assert.equal(result.execution.status, 'saved'); assert.deepEqual(result.execution.scenes.map(scene => scene.promptId), jobs);
  assert.equal(result.execution.exports.length, 1); assert.equal(result.execution.exports[0].id, exportId);
  assert.equal(f.calls.filter(call => call[0] === 'plan').length, 1); assert.equal(f.calls.filter(call => call[0] === 'generate').length, 1);
});

test('one-click production replaces only a stale plan with one current scene writing call', async t => {
  const f = await fixture(t), work = await f.planned(), changed = await f.service.save(work.id, { revision: work.revision, concept: 'A flowing visual journey through sunrise and vibrant city lights.' });
  assert.equal(changed.planStale, true); await f.service.produce(changed.id, { revision: changed.revision }); const result = await f.terminal(work.id);
  assert.equal(result.execution.status, 'saved'); assert.equal(result.planStale, false); assert.notEqual(result.plan.id, work.plan.id);
  assert.equal(f.calls.filter(call => call[0] === 'plan').length, 2); assert.equal(f.calls.filter(call => call[0] === 'plan').at(-1)[1].visualDirection, changed.concept);
  assert.equal(f.calls.filter(call => call[0] === 'generate').length, 1);
});

test('one-click planning immediately returns progress, blocks duplicate work and can be stopped', async t => {
  const f = await fixture(t, { planWait: true }), work = await f.create();
  const accepted = await f.service.produce(work.id, { revision: work.revision });
  assert.equal(accepted.operation.status, 'planning'); assert.equal(accepted.execution.status, 'planning'); assert.equal(f.service.busy('env_1'), true);
  await assert.rejects(f.service.produce(work.id, { revision: accepted.revision }), /active operation/);
  await assert.rejects(f.service.save(work.id, { revision: accepted.revision, concept: 'Cannot replace active inputs' }), /Stop/);
  await f.service.stop(work.id); const result = await f.terminal(work.id);
  assert.equal(result.execution.status, 'canceled'); assert.equal(result.plan, null);
  assert.equal(f.calls.filter(call => call[0] === 'create').length, 0); assert.equal(f.calls.filter(call => call[0] === 'generate').length, 0);
});

test('one-click production fails visibly without retrying a failed writer or submitting native work', async t => {
  const f = await fixture(t), work = await f.create();
  f.args.planner.plan = async input => { f.calls.push(['plan', copy(input)]); throw new Error('Local writer unavailable'); };
  await f.service.produce(work.id, { revision: work.revision }); const result = await f.terminal(work.id);
  assert.equal(result.execution.status, 'failed'); assert.match(result.execution.error, /Local writer unavailable/);
  assert.equal(f.calls.filter(call => call[0] === 'plan').length, 1); assert.equal(f.calls.filter(call => call[0] === 'create').length, 0);
});

test('one-click production verifies the original bytes and current revision before any writing or rendering', async t => {
  const f = await fixture(t), work = await f.create(), saved = await f.service.save(work.id, { revision: work.revision, name: 'Keep the newer saved name' });
  await assert.rejects(f.service.produce(work.id, { revision: work.revision }), /another view/);
  assert.equal((await f.service.get(work.id)).name, saved.name); assert.equal(f.calls.filter(call => call[0] === 'plan').length, 0);
  f.setSource({ ...f.source(), revision: 'b'.repeat(64) }); await f.service.produce(work.id, { revision: saved.revision }); const result = await f.terminal(work.id);
  assert.equal(result.execution.status, 'failed'); assert.match(result.execution.error, /recording changed/);
  assert.equal(f.calls.filter(call => call[0] === 'plan').length, 0); assert.equal(f.calls.filter(call => call[0] === 'generate').length, 0);
});

test('restarting one-click planning marks it interrupted without automatic generation', async t => {
  const f = await fixture(t, { planWait: true }), work = await f.create(); await f.service.produce(work.id, { revision: work.revision }); await f.service.close();
  const reopened = await createMusicVideo(f.args); t.after(() => reopened.close()); const result = await reopened.get(work.id);
  assert.equal(result.execution.status, 'interrupted'); assert.equal(result.plan, null); assert.equal(f.calls.filter(call => call[0] === 'generate').length, 0);
});

test('Stop during native generation admission cancels the run admitted after the first stop read', async t => {
  const f = await fixture(t), work = await f.planned(), original = f.args.videoProjects.generate;
  let enter, release; const entered = new Promise(resolve => { enter = resolve; }), gate = new Promise(resolve => { release = resolve; });
  f.args.videoProjects.generate = async (...args) => { enter(); await gate; return original(...args); };
  await f.service.produce(work.id, { revision: work.revision }); await entered;
  try { await f.service.stop(work.id); } finally { release(); }
  const result = await f.terminal(work.id), project = f.projects.get(result.videoProjectId);
  assert.equal(result.execution.status, 'canceled'); assert.equal(project.run.status, 'canceled');
  assert.equal(f.calls.filter(call => call[0] === 'stop').length, 1); assert.equal(f.calls.filter(call => call[0] === 'export').length, 0);
});

test('Stop during assembly admission cancels the export created after the first stop read', async t => {
  const f = await fixture(t), work = await f.planned(), original = f.args.videoProjects.exportProject;
  let enter, release; const entered = new Promise(resolve => { enter = resolve; }), gate = new Promise(resolve => { release = resolve; });
  f.args.videoProjects.exportProject = async (...args) => { enter(); await gate; return original(...args); };
  await f.service.produce(work.id, { revision: work.revision }); await entered;
  try { await f.service.stop(work.id); } finally { release(); }
  const result = await f.terminal(work.id), project = f.projects.get(result.videoProjectId);
  assert.equal(result.execution.status, 'canceled'); assert.equal(project.exports[0].status, 'canceled');
  assert.equal(f.calls.filter(call => call[0] === 'cancelExport').length, 1);
});

test('Stop arriving after final completion cannot leave a completed work permanently stopping', async t => {
  const options = {}, f = await fixture(t, options), work = await f.planned(); let stopping;
  options.onActivity = event => { if (event.data.status === 'complete' && event.data.phase === 'saved') stopping = f.service.stop(work.id); };
  await f.service.produce(work.id, { revision: work.revision }); await f.terminal(work.id); assert.ok(stopping); await stopping;
  const result = await f.service.get(work.id); assert.equal(result.operation.status, 'complete'); assert.equal(result.execution.status, 'saved');
});

test('clients may edit visual directions but cannot drop, reorder or retime issued scenes', async t => {
  const f = await fixture(t), work = await f.create(), preview = await f.service.plan(work.id, { revision: work.revision });
  await assert.rejects(f.service.save(work.id, { revision: preview.revision, plan: { ...preview.plan, scenes: [...preview.plan.scenes].reverse() } }), /timing and scene order/);
  const changed = copy(preview.plan); changed.scenes[0].duration = 1; await assert.rejects(f.service.save(work.id, { revision: preview.revision, plan: changed }), /timing and scene order/);
  const edit = copy(preview.plan); edit.scenes[0].prompt = 'A bright colorful alternative action.';
  const applied = await f.service.save(work.id, { revision: preview.revision, plan: edit }); assert.equal(applied.plan.scenes[0].prompt, edit.scenes[0].prompt);
});

test('preview returns admitted native settings so a later ordinary save cannot invalidate its own plan', async t => {
  const f = await fixture(t, { normalizeSettings: true }), work = await f.create({ settings: { ...settings, sourceId: '', lastSourceId: '' } });
  const preview = await f.service.plan(work.id, { revision: work.revision });
  assert.equal(Object.hasOwn(preview.settings, 'sourceId'), false); assert.equal(Object.hasOwn(preview.settings, 'lastSourceId'), false);
  const renamed = await f.service.save(work.id, { revision: preview.revision, name: 'Named while previewing', settings: preview.settings });
  const applied = await f.service.save(work.id, { revision: renamed.revision, plan: preview.plan });
  assert.equal(applied.planStale, false); assert.equal(applied.name, 'Named while previewing'); assert.equal(applied.plan.scenes.length, 2);
});

test('same selected model/profile generates all scenes and saves one original full song', async t => {
  const f = await fixture(t), work = await f.planned(); await f.service.generate(work.id, { revision: work.revision }); const result = await f.terminal(work.id);
  assert.equal(result.execution.status, 'saved'); assert.equal(result.execution.progress.completed, 2); assert.equal(result.execution.exports[0].assetId, 'video_asset_1');
  const creation = f.calls.find(call => call[0] === 'create'); assert.equal(creation[3].source.lyrics, f.source().lyrics); assert.equal(creation[3].workId, work.id);
  assert.equal(creation[2].audioTrack.trimEnd, 12); assert.equal(creation[2].audioTrack.volumeDb, 0); assert.equal(creation[2].audioTrack.originalVolumeDb, -60);
  for (const scene of creation[2].scenes) { assert.equal(scene.settings.samplingProfileId, settings.samplingProfileId); assert.equal(scene.settings.steps, 4); assert.equal(scene.settings.frames, 158); assert.equal(scene.trimEnd, 6); assert.equal(scene.settings.generateAudio, false); }
  const timeline = f.calls.filter(call => call[0] === 'save').find(call => call[2].timeline)?.[2].timeline;
  assert.equal(timeline.reduce((sum, clip) => sum + clip.trimEnd - clip.trimStart, 0), 12); assert.ok(timeline.every(clip => clip.source.environmentId === 'env_1'));
  assert.equal(f.calls.filter(call => call[0] === 'generate').length, 1); assert.equal(f.calls.filter(call => call[0] === 'export').length, 1);
});

test('busy work rejects duplicate Generate and edits; Stop cancels its owned native run', async t => {
  const f = await fixture(t, { hold: true }), work = await f.planned(); await f.service.generate(work.id, { revision: work.revision });
  const running = await f.service.get(work.id); await assert.rejects(f.service.generate(work.id, { revision: running.revision }), /active operation/);
  await assert.rejects(f.service.save(work.id, { revision: running.revision, concept: 'edit while generating' }), /Stop/);
  await f.service.stop(work.id); const result = await f.terminal(work.id); assert.equal(result.execution.status, 'canceled'); assert.equal(f.calls.filter(call => call[0] === 'stop').length, 1);
  assert.equal(f.calls.filter(call => call[0] === 'export').length, 0);
});

test('empty optional image slots and omitted native slots are equivalent and completed scenes are never rendered again', async t => {
  const f = await fixture(t, { emptyOptionalSources: true }), work = await f.planned();
  await f.service.generate(work.id, { revision: work.revision, autoSave: false }); let result = await f.terminal(work.id);
  assert.equal(result.execution.status, 'complete'); assert.ok(result.execution.scenes.every(scene => scene.status === 'complete'));
  const originalJobs = result.execution.scenes.map(scene => scene.promptId);
  await f.service.generate(work.id, { revision: result.revision }); result = await f.terminal(work.id);
  assert.equal(result.execution.status, 'saved'); assert.deepEqual(result.execution.scenes.map(scene => scene.promptId), originalJobs);
  assert.equal(f.calls.filter(call => call[0] === 'generate').length, 1); assert.equal(f.calls.filter(call => call[0] === 'export').length, 1);
});

test('nonempty image identities remain significant when comparing a completed take', async t => {
  const f = await fixture(t), work = await f.planned(); await f.service.generate(work.id, { revision: work.revision, autoSave: false }); let result = await f.terminal(work.id);
  const project = f.projects.get(result.videoProjectId); project.scenes[0].candidates[0].settings.sourceId = 'different_real_image';
  result = await f.service.get(work.id); assert.equal(result.execution.scenes[0].status, 'stale');
  await assert.rejects(f.service.saveFilm(work.id, { revision: result.revision }).then(() => f.terminal(work.id)).then(value => { if (value.execution.status === 'failed') throw new Error(value.execution.error); }), /current take/);
});

test('selected scene regeneration preserves other completed takes and a manual save does not render them again', async t => {
  const f = await fixture(t), work = await f.planned(); await f.service.generate(work.id, { revision: work.revision, autoSave: false }); let result = await f.terminal(work.id);
  const ids = result.execution.scenes.map(scene => scene.promptId), sceneId = result.plan.scenes[0].id;
  await f.service.generate(work.id, { revision: result.revision, sceneIds: [sceneId], autoSave: false }); result = await f.terminal(work.id);
  assert.notEqual(result.execution.scenes[0].promptId, ids[0]); assert.equal(result.execution.scenes[1].promptId, ids[1]);
  await f.service.saveFilm(work.id, { revision: result.revision }); result = await f.terminal(work.id); assert.equal(result.execution.status, 'saved');
  assert.equal(f.calls.filter(call => call[0] === 'generate').length, 2); assert.equal(f.calls.filter(call => call[0] === 'generate')[1][2].sceneIds.length, 1);
});

test('changed source bytes prevent native generation even if edited music metadata looks similar', async t => {
  const f = await fixture(t), work = await f.planned(); f.setSource({ ...f.source(), revision: 'b'.repeat(64) });
  await assert.rejects(f.service.generate(work.id, { revision: work.revision }), /recording changed/); assert.equal(f.calls.filter(call => call[0] === 'generate').length, 0);
});

test('an older saved video is not presented as current after one scene is regenerated', async t => {
  const f = await fixture(t), work = await f.planned(); await f.service.generate(work.id, { revision: work.revision }); let result = await f.terminal(work.id);
  assert.equal(result.execution.status, 'saved'); assert.equal(result.execution.exports[0].current, true);
  await f.service.generate(work.id, { revision: result.revision, sceneIds: [result.plan.scenes[0].id], autoSave: false }); result = await f.terminal(work.id);
  assert.equal(result.execution.status, 'complete'); assert.equal(result.execution.exports[0].current, false);
});

test('a completed project response carries the newest work revision committed while the media read yielded', async t => {
  const f = await fixture(t), work = await f.planned(); await f.service.generate(work.id, { revision: work.revision, autoSave: false }); const completed = await f.terminal(work.id);
  const gate = f.pauseNextProjectRead(), waiting = f.service.get(work.id); await gate.entered;
  let edited;
  try { edited = await f.service.save(work.id, { revision: completed.revision, name: 'Newest committed work' }); } finally { gate.release(); }
  const result = await waiting;
  assert.equal(result.execution.status, 'complete'); assert.equal(result.revision, edited.revision); assert.equal(result.name, edited.name);
  await f.service.saveFilm(work.id, { revision: result.revision }); assert.equal((await f.terminal(work.id)).execution.status, 'saved');
});

test('a project identity changed during a media read is read again with the current plan and revision', async t => {
  const f = await fixture(t), work = await f.planned(); await f.service.generate(work.id, { revision: work.revision, autoSave: false }); const completed = await f.terminal(work.id);
  const gate = f.pauseNextProjectRead(), waiting = f.service.get(work.id); await gate.entered;
  let current;
  try {
    const preview = await f.service.plan(work.id, { revision: completed.revision });
    const applied = await f.service.save(work.id, { revision: preview.revision, plan: preview.plan });
    await f.service.generate(work.id, { revision: applied.revision, autoSave: false }); current = await f.terminal(work.id);
  } finally { gate.release(); }
  const result = await waiting;
  assert.notEqual(result.videoProjectId, completed.videoProjectId); assert.equal(result.videoProjectId, current.videoProjectId);
  assert.equal(result.plan.id, current.plan.id); assert.equal(result.revision, current.revision);
  assert.deepEqual(result.execution.scenes.map(scene => scene.promptId), current.execution.scenes.map(scene => scene.promptId));
  assert.ok(result.execution.scenes.every(scene => scene.status === 'complete'));
});

test('later music metadata edits do not replace the captured lyrics/style', async t => {
  const f = await fixture(t), work = await f.create(); f.setSource({ ...f.source(), lyrics: 'new draft text', style: 'different editable draft' });
  const preview = await f.service.plan(work.id, { revision: work.revision }); const input = f.calls.find(call => call[0] === 'plan')[1];
  assert.equal(input.source.lyrics, work.source.lyrics); assert.equal(input.source.style, work.source.style); assert.equal(preview.plan.scenes.length, 2);
});

test('new model settings invalidate an issued plan without deleting its authored content', async t => {
  const f = await fixture(t), work = await f.planned(); const changed = await f.service.save(work.id, { revision: work.revision, settings: { ...work.settings, width: 704 } });
  assert.equal(changed.planStale, true); assert.equal(changed.plan.scenes[0].prompt, work.plan.scenes[0].prompt);
  await assert.rejects(f.service.generate(work.id, { revision: changed.revision }), /current song and video settings/);
});

test('failed output indexing is visible and retrying Save uses completed scenes', async t => {
  const f = await fixture(t, { failedExport: true }), work = await f.planned(); await f.service.generate(work.id, { revision: work.revision }); let result = await f.terminal(work.id);
  assert.equal(result.execution.status, 'failed'); assert.match(result.execution.error, /Output folder/); assert.equal(result.execution.scenes.filter(scene => scene.status === 'complete').length, 2);
  f.setFailedExport(false); await f.service.saveFilm(work.id, { revision: result.revision }); result = await f.terminal(work.id);
  assert.equal(result.execution.status, 'saved'); assert.equal(f.calls.filter(call => call[0] === 'generate').length, 1);
});

test('restarting marks in-flight production interrupted and never submits it automatically', async t => {
  const f = await fixture(t, { hold: true }), work = await f.planned(); await f.service.generate(work.id, { revision: work.revision }); await f.service.close();
  const reopened = await createMusicVideo(f.args); t.after(() => reopened.close()); const result = await reopened.get(work.id);
  assert.equal(result.operation.status, 'interrupted'); assert.equal(f.calls.filter(call => call[0] === 'generate').length, 1);
  assert.equal((await reopened.list()).items.length, 1);
});

test('writer cancellation does not create or submit an empty video project', async t => {
  const f = await fixture(t, { planWait: true }), work = await f.create(); const waiting = f.service.plan(work.id, { revision: work.revision });
  for (let attempt = 0; attempt < 1000 && !f.calls.some(call => call[0] === 'plan'); attempt++) await new Promise(resolve => setTimeout(resolve, 1));
  await f.service.stop(work.id); await assert.rejects(waiting, /Stopped writer/);
  assert.equal(f.calls.filter(call => call[0] === 'create').length, 0); assert.equal((await f.service.get(work.id)).operation.status, 'canceled');
});

test('optimistic revisions preserve newer edits and invalid saved records remain on disk', async t => {
  const f = await fixture(t), work = await f.create(); await f.service.save(work.id, { revision: work.revision, name: 'Newer name' });
  await assert.rejects(f.service.save(work.id, { revision: work.revision, name: 'Stale name' }), /another view/); assert.equal((await f.service.get(work.id)).name, 'Newer name');
  await f.service.close(); const filename = join(f.directory, (await readdir(f.directory)).find(name => name.endsWith('.json'))); const original = await readFile(filename, 'utf8');
  await writeFile(filename, '{broken'); await assert.rejects(createMusicVideo(f.args), /preserved/); assert.equal(await readFile(filename, 'utf8'), '{broken'); await writeFile(filename, original);
});

test('routes expose the installed writer, verified source, and shared saved work list', async t => {
  const f = await fixture(t), work = await f.create();
  assert.equal((await f.service.handle({ method: 'GET', path: '/api/music-video/status' })).data.ready, true);
  assert.equal((await f.service.handle({ method: 'GET', path: '/api/music-video/sources/song_1' })).data.assetId, 'song_1');
  assert.equal((await f.service.handle({ method: 'GET', path: '/api/music-video/works' })).data.items[0].id, work.id);
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/not-music-video' }), null);
});
