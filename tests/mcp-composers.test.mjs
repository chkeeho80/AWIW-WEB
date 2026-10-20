import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { createMcpComposers } from '../backend/mcp-composers.mjs';
import { createComposerTools, composerSchemas } from '../mcp/composer-tools.mjs';
import { composerCatalog, composerJob } from '../mcp/composer-projections.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';
import { normalizeEditRegionOptions, IMAGE_EDIT_REGION_LIMITS } from '../backend/comfy-image-edit-region-options.mjs';

const requestId = '019a021b-65db-7000-8000-111111111111', environmentId = 'fixture-comfy';
const assetId = 'image_019a021b-65db-7000-8000-222222222222';
const inputs = {
  video: { requestId, environmentId, settings: { recipeId: 'fixture-video', prompt: '카메라를 향해 걸어오는 고양이', frames: 361 }, sourceAssetId: assetId },
  music: { requestId, environmentId, settings: { recipeId: 'ace-step-1.5', style: 'Acoustic guitar, gentle Korean vocals', lyrics: '햇살이 창을 두드려' } },
  'image-edit': { requestId, environmentId, assetId, selection: { x: 1, y: 2, width: 3, height: 4 }, settings: { engine: 'flux3-reference-edit', operation: 'modify', replacementPrompt: 'A blue ceramic cup' } },
  voice: { requestId, kind: 'tts', settings: { modelId: 'qwen3-tts-custom-voice', text: '안녕하세요', language: 'Korean', voice: 'sohee' } },
};
const error = (statusCode, message) => Object.assign(new Error(message), { statusCode });
async function fixture(t, { loseReply = false, uncertain = false, prepareFailure = false } = {}) {
  const root = await ensureDevelopmentDirectory(process.cwd(), 'partner-mcp-2026-10-19', 'composer-fixtures');
  const directory = await mkdtemp(path.join(root, 'fixture-'));
  assert.ok(path.resolve(directory).startsWith(path.resolve(root) + path.sep));
  t.after(() => rm(directory, { recursive: true }));
  const nativePath = path.join(directory, 'native.json'), native = [], voices = new Map();
  const calls = { generated: [], imported: [], saved: [], persisted: 0 };
  const persist = async () => { calls.persisted++; await writeFile(nativePath, JSON.stringify(native)); };
  const nativeAdmission = {
    reserve: async value => {
      let row = native.find(row => row.requestId === value.requestId && row.mcpComposerKind === value.kind && row.environmentId === value.environmentId);
      if (!row) { row = { environmentId: value.environmentId, requestId: value.requestId, requestFingerprint: value.fingerprint,
        mcpComposerRequest: true, mcpComposerKind: value.kind, status: 'submitting' }; native.push(row); await persist(); }
      return row;
    }, find: async value => native.find(row => row.requestId === value.requestId && row.mcpComposerKind === value.kind && row.environmentId === value.environmentId), persist,
  };
  const port = kind => ({
    catalog: async () => ({ environment: { id: environmentId, name: 'Fixture', connection: 'connected', root: 'C:\\PRIVATE' }, recipes: [{ id: 'fixture-' + kind, available: true, defaults: inputs[kind]?.settings, models: ['relative/model.safetensors'], output: { root: 'C:\\PRIVATE' } }] }),
    source: async (env, body) => { calls.imported.push({ kind, env, body }); return kind === 'music'
      ? { id: 'fixture_music_source', assetId: body.assetId, revision: 'a'.repeat(64), duration: 40 }
      : { id: 'fixture_source', width: 10, height: 10 }; },
    generate: async (env, body, admission) => {
      calls.generated.push({ kind, env, body });
      if (prepareFailure) throw error(409, 'C:\\PRIVATE model absent');
      await admission.assertExecutionAdmission();
      assert.equal(JSON.parse(await readFile(nativePath, 'utf8')).find(row => row.mcpComposerKind === kind).mcpComposerDispatchPrepared, true);
      if (uncertain) throw error(502, 'No acknowledgement');
      Object.assign(admission.jobReservation, { promptId: `prompt_${kind}`, status: 'complete', outputsFinalized: true,
        settings: body.settings || body, files: [{ filename: kind === 'video' ? 'result.mp4' : kind === 'music' ? 'result.wav' : 'result.png', type: 'output', privatePath: 'C:\\PRIVATE' }] });
      await persist();
      if (loseReply) throw error(502, 'Accepted but reply lost');
      return { prompt_id: admission.jobReservation.promptId };
    },
    getJob: async (env, promptId) => { const row = native.find(row => row.environmentId === env && row.promptId === promptId); if (!row) throw error(404, 'Not found'); return row; },
    save: async (env, promptId, body) => { calls.saved.push({ kind, env, promptId, body }); return { assetId, sourceId: 'fixture_source', path: 'C:\\PRIVATE' }; },
  });
  const voice = {
    catalog: async () => ({ ttsModels: [{ modelId: 'qwen3-tts-custom-voice', ready: true, voices: ['sohee'], directory: 'C:\\PRIVATE' }], voicePresets: { items: [{ id: 'ko-male', name: 'Korean male', referenceText: 'private reference', path: 'C:\\PRIVATE' }] } }),
    putSource: async body => { calls.imported.push({ kind: 'voice', body }); return { id: '019a021b-65db-7000-8000-333333333333', referenceText: '참조 음성입니다.' }; },
    submit: async (body, admission) => {
      calls.generated.push({ kind: 'voice', body, admission });
      if (uncertain) throw error(502, 'Unconfirmed Voice submission');
      const run = { id: admission.requestId, kind: body.kind, status: 'complete', settings: body.settings,
        mcpRequestFingerprint: admission.fingerprint, result: { text: '받아쓰기 결과' }, outputPath: 'C:\\PRIVATE' };
      voices.set(run.id, run);
      if (loseReply) throw error(502, 'Accepted Voice reply lost');
      return run;
    }, get: async id => { if (!voices.has(id)) throw error(404, 'Not found'); return voices.get(id); },
    save: async (id, body) => { calls.saved.push({ kind: 'voice', id, body }); const run = voices.get(id);
      if (run.kind === 'stt') { run.saved = { type: 'voice-work', workId: 'voice-transcript-' + run.id, route: '#composer/voice', text: body.text ?? run.result.text, savedAt: new Date().toISOString() }; return { run, work: run.saved }; }
      run.saved = { assetId }; return { run, asset: run.saved }; },
  };
  const options = { directory: path.join(directory, 'journal'), video: port('video'), music: port('music'), imageEdit: port('image-edit'), voice, nativeAdmission };
  const service = await createMcpComposers(options); t.after(() => service.close());
  return { service, options, calls, native, voices, directory };
}

for (const kind of Object.keys(inputs)) {
  test(`${kind}: accepted reply loss recovers exact receipt and replay does not generate`, async t => {
    const f = await fixture(t, { loseReply: true });
    const result = await f.service.generate(kind, inputs[kind]);
    assert.equal(result.status, 'complete'); assert.ok(result.nativeId); assert.equal(f.calls.generated.length, 1);
    assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
    const replay = await f.service.generate(kind, inputs[kind]); assert.equal(replay.nativeId, result.nativeId); assert.equal(f.calls.generated.length, 1);
    await f.service.close(); const restarted = await createMcpComposers(f.options); t.after(() => restarted.close());
    assert.equal((await restarted.get(kind, kind === 'voice' ? undefined : environmentId, requestId)).nativeId, result.nativeId);
    const body = { requestId, ...(kind === 'voice' ? {} : { environmentId }), ...(['video', 'music'].includes(kind) ? { fileIndex: 0 } : {}) };
    assert.equal((await restarted.save(kind, body)).asset.assetId, assetId);
    assert.equal((await restarted.save(kind, body)).asset.assetId, assetId);
    assert.equal(f.calls.saved.length, 1);
  });
}
test('video uses asset IDs and preserves dynamic native frames without a fixed 241 cap', async t => {
  const f = await fixture(t); await f.service.generate('video', inputs.video);
  assert.deepEqual(f.calls.imported[0].body, { assetId });
  const generated = f.calls.generated[0].body.settings;
  assert.equal(generated.frames, 361); assert.equal(generated.sourceId, 'fixture_source'); assert.equal(generated.mode, 'image');
  assert.deepEqual(generated.output, { folder: 'MCP Videos', format: 'mp4', embedWorkflow: true });
});

test('Music Repaint pins the registered original revision and recovers its exact repair without regenerating', async t => {
  const f = await fixture(t, { loseReply: true });
  const input = { ...inputs.music, settings: { ...inputs.music.settings, taskType: 'repaint', sourceAssetId: assetId,
    repaintingStart: 36, repaintingEnd: 48, maxDuration: 48, format: 'flac' } };
  const result = await f.service.generate('music', input);
  assert.equal(f.calls.imported.length, 1);
  assert.deepEqual(f.calls.imported[0], { kind: 'music', env: environmentId, body: { assetId } });
  assert.equal(f.calls.generated[0].body.settings.sourceRevision, 'a'.repeat(64));
  assert.equal(result.settings.taskType, 'repaint');
  assert.equal(result.settings.sourceAssetId, assetId);
  assert.equal(result.settings.sourceRevision, 'a'.repeat(64));
  assert.equal(result.settings.repaintingStart, 36);
  assert.equal(result.settings.repaintingEnd, 48);
  assert.equal(result.settings.maxDuration, 48);
  await f.service.generate('music', input);
  assert.equal(f.calls.generated.length, 1);
  await f.service.close();
  const restarted = await createMcpComposers(f.options); t.after(() => restarted.close());
  const restored = await restarted.get('music', environmentId, requestId);
  assert.deepEqual(restored.settings, result.settings);
  assert.equal((await restarted.save('music', { environmentId, requestId, fileIndex: 0 })).asset.assetId, assetId);
  assert.equal(f.calls.generated.length, 1);
});

test('Music Repaint rejects a changed original before generation', async t => {
  const f = await fixture(t);
  const input = { ...inputs.music, settings: { ...inputs.music.settings, taskType: 'repaint', sourceAssetId: assetId,
    sourceRevision: 'b'.repeat(64), repaintingStart: 36, repaintingEnd: 48, maxDuration: 48 } };
  await assert.rejects(f.service.generate('music', input), { statusCode: 409 });
  assert.equal(f.calls.generated.length, 0);
});
test('image edit creates a bounded pixel mask and retains the existing edit pipeline', async t => {
  const f = await fixture(t); await f.service.generate('image-edit', inputs['image-edit']);
  const generated = f.calls.generated[0].body;
  assert.equal(generated.sourceId, 'fixture_source'); assert.match(generated.maskDataUrl, /^data:image\/png;base64,/);
  assert.equal(generated.replacementPrompt, 'A blue ceramic cup'); assert.equal(generated.engine, 'flux3-reference-edit');
  assert.equal('directorOpeningComposition' in generated, false);
});
test('uncertain native dispatch remains fenced through restart and replay', async t => {
  const f = await fixture(t, { uncertain: true }); await assert.rejects(f.service.generate('video', inputs.video));
  await f.service.close(); const restarted = await createMcpComposers(f.options); t.after(() => restarted.close());
  const result = await restarted.generate('video', inputs.video);
  assert.equal(result.status, 'unknown'); assert.equal(result.recoveryRequired, true); assert.equal(f.calls.generated.length, 1);
  await assert.rejects(restarted.save('video', { environmentId, requestId, fileIndex: 0 }), { statusCode: 409 });
});
test('pre-dispatch failures stay failed and never blindly retry under the same ID', async t => {
  const f = await fixture(t, { prepareFailure: true }); await assert.rejects(f.service.generate('music', inputs.music));
  const result = await f.service.generate('music', inputs.music); assert.equal(result.status, 'failed'); assert.equal(f.calls.generated.length, 1);
});
test('changed inputs conflict, arbitrary jobs and cross-environment requests stay inaccessible', async t => {
  const f = await fixture(t); await f.service.generate('video', inputs.video);
  await assert.rejects(f.service.generate('video', { ...inputs.video, settings: { ...inputs.video.settings, prompt: 'Different' } }), { statusCode: 409 });
  await assert.rejects(f.service.get('video', 'another_env', requestId), { statusCode: 404 });
  await assert.rejects(f.service.get('music', environmentId, requestId), { statusCode: 404 });
});
test('backend and tools reject raw paths, URLs, graphs, source IDs, destinations and unsupported engines', async t => {
  const f = await fixture(t);
  for (const extra of [{ workflow: {} }, { output: { folder: 'C:\\secret' } }, { sourceId: 'arbitrary' }, { graph: {} }]) {
    await assert.rejects(f.service.generate('video', { ...inputs.video, settings: { ...inputs.video.settings, ...extra } }), { statusCode: 400 });
  }
  await assert.rejects(f.service.generate('video', { ...inputs.video, settings: { ...inputs.video.settings, models: { primary: 'C:\\secret' } } }), { statusCode: 400 });
  assert.equal(f.calls.generated.length, 0);
});
test('Voice transcription saves a Voice work and reference presets retain the original speech save semantics', async t => {
  const f = await fixture(t);
  const stt = { requestId, kind: 'stt', settings: { modelId: 'qwen3-asr-0.6b', language: 'Korean' }, sourceAssetId: assetId };
  const result = await f.service.generate('voice', stt); assert.equal(result.kind, 'stt'); assert.equal(result.outputs[0].text, '받아쓰기 결과');
  const saved = await f.service.save('voice', { requestId }); assert.equal(saved.asset, undefined); assert.equal(saved.work.workId, 'voice-transcript-' + requestId); assert.equal(saved.work.url, '#composer/voice'); assert.equal(saved.work.text, '받아쓰기 결과');
  const reference = { ...inputs.voice, requestId: '019a021b-65db-7000-8000-444444444444', settings: { modelId: 'cosyvoice3-0.5b', text: '반갑습니다', language: 'Korean' }, presetId: 'ko-male' };
  await f.service.generate('voice', reference);
  assert.equal(f.calls.generated[1].body.settings.referenceText, '참조 음성입니다.');
  assert.deepEqual(f.calls.imported[1].body, { presetId: 'ko-male' });
});
test('Voice work save recovers a lost reply across restart without another save or transcription', async t => {
  const f = await fixture(t), originalSave = f.options.voice.save; let lost = true;
  f.options.voice.save = async (...args) => { const receipt = await originalSave(...args); if (lost) { lost = false; throw error(502, 'Lost work save reply'); } return receipt; };
  await f.service.generate('voice', { requestId, kind: 'stt', settings: { language: 'Korean' }, sourceAssetId: assetId });
  await assert.rejects(f.service.save('voice', { requestId, name: 'Saved transcription' }), { statusCode: 502 });
  await f.service.close(); const restarted = await createMcpComposers(f.options); t.after(() => restarted.close());
  const recovered = await restarted.get('voice', undefined, requestId); assert.equal(recovered.work.workId, 'voice-transcript-' + requestId); assert.equal(recovered.asset, undefined);
  assert.deepEqual((await restarted.save('voice', { requestId, name: 'Saved transcription' })).work, recovered.work);
  assert.equal(f.calls.saved.length, 1); assert.equal(f.calls.generated.length, 1);
});
test('previously saved Voice Prompt receipts stay assets without migration or duplicate saving', async t => {
  const f = await fixture(t); await f.service.generate('voice', { requestId, kind: 'stt', settings: { language: 'Korean' }, sourceAssetId: assetId });
  f.voices.get(requestId).saved = { assetId: 'legacy_voice_prompt', type: 'prompt', route: '#assets/prompts' };
  const saved = await f.service.save('voice', { requestId }); assert.equal(saved.asset.assetId, 'legacy_voice_prompt'); assert.match(saved.asset.url, /^#prompts\/library/); assert.equal(saved.work, undefined); assert.equal(f.calls.saved.length, 0);
});
test('Voice work receipts are projected only for transcription and cannot select a route', () => {
  const work = { type: 'voice-work', workId: 'voice-transcript-one', route: 'https://PRIVATE', text: 'saved words', path: 'C:\\PRIVATE' };
  const saved = composerJob({ kind: 'stt', work }, { composer: 'voice', requestId });
  assert.equal(saved.work.url, '#composer/voice'); assert.equal(saved.work.text, 'saved words'); assert.doesNotMatch(JSON.stringify(saved), /PRIVATE/);
  for (const composer of ['voice', 'video', 'music', 'image-edit']) assert.equal(composerJob({ kind: 'tts', work }, { composer, requestId }).work, undefined);
  assert.equal(composerJob({ kind: 'stt', work: { ...work, workId: '../invalid' } }, { composer: 'voice', requestId }).work, undefined);
});
test('safe projections expose readiness and installed choices without private paths or raw errors', () => {
  const catalog = composerCatalog({ recipes: [{ id: 'h3', available: true, models: { primary: ['models/model.safetensors', 'C:\\PRIVATE'] }, reason: 'C:\\PRIVATE' }], environment: { root: 'C:\\PRIVATE' } }, { composer: 'video', environmentId });
  assert.deepEqual(catalog.recipes[0].models.primary, ['models/model.safetensors']); assert.equal(JSON.stringify(catalog).includes('PRIVATE'), false);
  const result = composerJob({ status: 'failed', error: 'C:\\PRIVATE', graph: { secret: true }, settings: { output: { folder: 'PRIVATE' } }, nativeId: 'prompt_fixture' }, { composer: 'video', requestId, environmentId });
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false); assert.equal('graph' in result, false);
});
test('tools send only named endpoints and apply strict schemas to direct execution', async () => {
  const requests = [], tools = createComposerTools({ request: async request => { requests.push(request); return { status: 'queued', outputs: [] }; } });
  assert.equal(tools.length, 16); assert.equal(new Set(tools.map(tool => tool.name)).size, 16);
  const tool = tools.find(tool => tool.name === 'awiw_video_generate'); await tool.execute(inputs.video);
  assert.equal(requests[0].path, '/api/mcp-composers/video/generate'); assert.deepEqual(requests[0].body, inputs.video);
  await assert.rejects(tool.execute({ ...inputs.video, path: '/api/delete' }));
  assert.equal(composerSchemas.video.safeParse({ ...inputs.video, sourceAssetId: '../private' }).success, false);
});
test('HTTP adapter accepts server URLSearchParams and rejects unknown query fields', async t => {
  const f = await fixture(t);
  const result = await f.service.handle({ method: 'GET', path: '/api/mcp-composers/video/catalog', query: new URLSearchParams({ environmentId }) });
  assert.equal(result.data.environmentId, environmentId); assert.equal(result.data.recipes.length, 1);
  await assert.rejects(f.service.handle({ method: 'GET', path: '/api/mcp-composers/video/catalog', query: new URLSearchParams({ environmentId, path: 'private' }) }), { statusCode: 400 });
});
test('shutdown while a registered image is preparing prevents a later native dispatch', async t => {
  const f = await fixture(t); let release, started;
  const held = new Promise(done => { release = done; }), entered = new Promise(done => { started = done; });
  f.options.video.source = async () => { started(); await held; return { id: 'fixture_source', width: 10, height: 10 }; };
  const operation = f.service.generate('video', inputs.video); await entered;
  const closing = f.service.close(); release();
  await assert.rejects(operation, { statusCode: 503 }); await closing;
  assert.equal(f.calls.generated.length, 0);
});
test('edit controls match the existing native contract before any journal or native admission', async t => {
  const f = await fixture(t), base = inputs['image-edit'];
  for (const setting of [{ contextPadding: 0 }, { engine: 'flux3-reference-edit', controlStrength: .7 }, { engine: 'reference-edit', controlStrength: .7 },
    { maskExpansion: IMAGE_EDIT_REGION_LIMITS.maskExpansion.max + 1 }, { feather: IMAGE_EDIT_REGION_LIMITS.feather.max + 1 }, { engine: 'native-inpaint', controlStrength: 0 }]) {
    await assert.rejects(f.service.generate('image-edit', { ...base, settings: { ...base.settings, ...setting } }), { statusCode: 400 });
  }
  const journal = await readFile(path.join(f.options.directory, 'state.json'), 'utf8').then(JSON.parse).catch(error => { if (error.code === 'ENOENT') return { requests: [] }; throw error; });
  assert.equal(journal.requests.length, 0); assert.equal(f.native.length, 0); assert.equal(f.calls.generated.length, 0); assert.equal(f.calls.imported.length, 0);
  const valid = await f.service.generate('image-edit', { ...base, settings: { ...base.settings, contextPadding: null, controlStrength: 1 } });
  assert.equal(valid.status, 'complete'); assert.equal(valid.requestId, requestId); assert.equal(f.calls.generated.length, 1);
  assert.deepEqual(normalizeEditRegionOptions({}), { maskExpansion: 3, feather: 1, contextPadding: null });
  for (const contextPadding of [32, 512]) assert.equal(normalizeEditRegionOptions({ contextPadding }).contextPadding, contextPadding);
  const catalog = await f.service.catalog('image-edit', environmentId);
  assert.deepEqual(catalog.regionControls, IMAGE_EDIT_REGION_LIMITS); assert.equal(catalog.controlStrength.customEngine, 'native-inpaint');
});
test('exact completed image-edit asset receipts expose copied authoring settings without changing files or records', async t => {
  const f = await fixture(t);
  assert.equal(f.service.recordedAssetSettings(assetId), null);
  await f.service.generate('image-edit', inputs['image-edit']);
  assert.equal(f.service.recordedAssetSettings(assetId), null, 'an unsaved generation cannot claim an asset');
  await f.service.save('image-edit', { requestId, environmentId });
  const before = await readFile(path.join(f.options.directory, 'state.json'), 'utf8');
  const counters = { generated: f.calls.generated.length, saved: f.calls.saved.length, persisted: f.calls.persisted };
  const value = f.service.recordedAssetSettings(assetId);
  assert.equal(value.kind, 'image-edit'); assert.equal(value.settings.engine, 'flux3-reference-edit'); assert.equal(value.settings.replacementPrompt, 'A blue ceramic cup');
  assert.equal('sourceId' in value.settings, false); assert.equal('maskDataUrl' in value.settings, false);
  value.settings.replacementPrompt = 'Changed returned copy';
  assert.equal(f.service.recordedAssetSettings(assetId).settings.replacementPrompt, 'A blue ceramic cup');
  assert.equal(f.service.recordedAssetSettings('image_another'), null); assert.equal(f.service.recordedAssetSettings('../private'), null);
  assert.equal(await readFile(path.join(f.options.directory, 'state.json'), 'utf8'), before);
  assert.deepEqual({ generated: f.calls.generated.length, saved: f.calls.saved.length, persisted: f.calls.persisted }, counters);
  await f.service.close(); const restarted = await createMcpComposers(f.options); t.after(() => restarted.close());
  assert.equal(restarted.recordedAssetSettings(assetId).settings.replacementPrompt, 'A blue ceramic cup');
});
