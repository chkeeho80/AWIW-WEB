import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import sharp from 'sharp';
import { createApp } from '../server.mjs';
import { createComfyService } from '../backend/comfy.mjs';
import { createGalleryService } from '../backend/gallery.mjs';
import { createMcpAssets } from '../backend/mcp-assets.mjs';
import { createMcpComposers } from '../backend/mcp-composers.mjs';
import { createMcpImageEditSave } from '../backend/mcp-image-edit-save.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const requestId = '019a021b-65db-7000-8000-111111111111', resultId = 'edit_019a021b-65db-7000-8000-222222222222';
const environmentId = 'fixture-environment';
const offline = () => { throw new Error('Integration fixtures cannot access external providers.'); };
const track = (service, name, events) => { const close = service.close; service.close = async () => { events.push(name); await close.call(service); }; return service; };

async function rootDirectory() {
  const parent = await ensureDevelopmentDirectory(process.cwd(), 'partner-assets-2026-10-19', 'server-fixtures');
  const directory = await mkdtemp(join(parent, 'fixture-')); return { parent, directory };
}
async function fixture(t, { fakeEngines = false } = {}) {
  const { parent, directory } = await rootDirectory(), events = [], calls = [], captures = {}, native = [], runs = new Map();
  const original = await sharp({ create: { width: 32, height: 24, channels: 4, background: { r: 12, g: 42, b: 92, alpha: .4 } } }).png().toBuffer();
  const result = await sharp({ create: { width: 32, height: 24, channels: 4, background: { r: 100, g: 20, b: 50, alpha: .4 } } }).png().toBuffer();
  const source = join(directory, 'originals'); await mkdir(source); await writeFile(join(source, 'selected.png'), original);
  const makePort = kind => ({ catalog: async () => ({ environment: { id: environmentId, name: 'Fixture', connection: 'connected', path: 'C:/private' }, recipes: [{ id: 'fixture-' + kind, available: true, defaults: {} }] }),
    source: async (environment, input) => { calls.push(['source', kind, environment, input]); return { id: 'edit_019a021b-65db-7000-8000-333333333333', width: 32, height: 24 }; },
    readSourceImage: async (environment, sourceId) => { calls.push(['materialized', environment, sourceId]); assert.equal(sourceId, resultId); return { buffer: result, width: 32, height: 24, name: 'exact-result.png' }; },
    generate: async (environment, body, admission) => { calls.push(['generate', kind, environment, body]); await admission.assertExecutionAdmission(); Object.assign(admission.jobReservation,
      { promptId: 'native-' + kind, status: 'complete', outputsFinalized: true, settings: body.settings || body, files: [{ filename: kind === 'video' ? 'native.mp4' : kind === 'music' ? 'native.wav' : 'wrong-native.png', type: 'output' }], ...(kind === 'image-edit' ? { result: { id: resultId } } : {}) }); },
    getJob: async (environment, promptId) => native.find(value => value.environmentId === environment && value.promptId === promptId),
  });
  const factories = {
    gallery: async options => track(await createGalleryService({ ...options, preparationDelayMs: 60000 }), 'gallery', events),
    mcpAssets: options => { captures.assets = options; return track(createMcpAssets(options), 'mcpAssets', events); },
    mcpImageEditSave: async options => { captures.saver = options; const service = track(await createMcpImageEditSave(options), 'mcpImageEditSave', events); captures.saverService = service; return service; },
    mcpComposers: async options => { captures.composers = options; return track(await createMcpComposers(options), 'mcpComposers', events); },
    comfy: async options => {
      const comfy = await createComfyService(options);
      if (fakeEngines) {
        comfy.videos = { ...comfy.videos, ...makePort('video') }; comfy.videoSources = { ...comfy.videoSources, source: comfy.videos.source }; comfy.music = { ...comfy.music, ...makePort('music') }; comfy.imageEdits = { ...comfy.imageEdits, ...makePort('image-edit') };
        comfy.mcpComposerAdmission = { reserve: async value => { const row = { environmentId: value.environmentId, requestId: value.requestId, requestFingerprint: value.fingerprint, mcpComposerKind: value.kind, status: 'submitting' }; native.push(row); return row; },
          find: async value => native.find(row => row.environmentId === value.environmentId && row.requestId === value.requestId && row.mcpComposerKind === value.kind), persist: async () => {} };
        const handle = comfy.handle;
        comfy.handle = async input => { if (input.method === 'POST' && /^\/api\/comfy\/environments\/fixture-environment\/(video|music)\/jobs\/native-(video|music)\/asset$/.test(input.path)) { calls.push(['native-save', input.path, input.body]); return { data: { assetId: 'image_fixture_saved', sourceId: 'gallery_source_fixture' } }; } return handle.call(comfy, input); };
      }
      return track(comfy, 'comfy', events);
    },
  };
  if (fakeEngines) factories.voice = () => ({
    catalog: async () => ({ ttsModels: [{ modelId: 'qwen3-tts-custom-voice', ready: true }], asrModels: [], voicePresets: { items: [] } }),
    submit: async (input, admission) => { await admission.assertExecutionAdmission(); calls.push(['voice-submit', input]); const run = { id: admission.requestId, kind: input.kind, status: 'complete', settings: input.settings, mcpRequestFingerprint: admission.fingerprint }; runs.set(run.id, run); return run; },
    get: async id => runs.get(id), save: async id => { calls.push(['voice-save', id]); const run = runs.get(id); run.saved = { assetId: 'image_voice_fixture' }; return { asset: run.saved }; },
    putSource: async () => ({ id: 'voice_source_fixture' }), handle: async () => null, activityJobs: () => [], close: async () => { events.push('voice'); },
  });
  let app;
  try { app = await createApp({ dataDir: join(directory, 'data'), appRoot: join(directory, 'product'), civitaiOptions: { fetchImpl: offline }, serviceFactories: factories }); }
  catch (error) { assert.ok(resolve(directory).startsWith(resolve(parent) + sep)); await rm(directory, { recursive: true, force: true }); throw error; }
  t.after(async () => { await app.close(); assert.ok(resolve(directory).startsWith(resolve(parent) + sep)); await rm(directory, { recursive: true, force: true }); });
  await app.gallery.addSource(source, { watch: false }); await app.gallery.waitForScans(); const assetId = app.gallery.listImages().items[0].id;
  await listenForFetch(app.server); const base = `http://127.0.0.1:${app.server.address().port}`;
  const request = async (path, body) => { const response = await fetch(base + path, { ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }), headers: { 'X-AWIW-Request': '1', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) } }); return { status: response.status, value: await response.json() }; };
  return { app, events, calls, captures, directory, source, original, result, assetId, request };
}

test('actual server dispatches asset search, opt-in detail text and bounded media through the existing Gallery', async t => {
  const f = await fixture(t);
  assert.equal(f.captures.assets.gallery, f.app.gallery);
  assert.equal(f.captures.saver.imageEdits, f.app.comfy.imageEdits);
  assert.equal(f.captures.composers.nativeAdmission, f.app.comfy.mcpComposerAdmission);
  assert.equal(f.captures.composers.imageEdit.save, f.captures.saverService.save);
  assert.equal(f.captures.saver.outputDirectory, join(f.directory, 'product', 'output', 'comfy', 'Image edits', 'MCP'));
  const search = await f.request('/api/mcp/assets/search?mediaType=image&query=selected&limit=1'); assert.equal(search.status, 200); assert.equal(search.value.items[0].assetId, f.assetId);
  assert.equal(search.value.items[0].availabilityEvidence, 'saved-index'); assert.equal(search.value.items[0].path, undefined);
  const get = await f.request('/api/mcp/assets/get/' + f.assetId); assert.equal(get.status, 200); assert.equal(get.value.text, undefined);
  const preview = await f.request('/api/mcp/assets/preview/' + f.assetId); assert.equal(preview.status, 200); assert.equal(preview.value.preview.mimeType, 'image/webp');
  assert.ok(preview.value.preview.width <= 768 && preview.value.preview.bytes < 256 * 1024);
  const reuse = await f.request('/api/mcp/assets/reuse/' + f.assetId); assert.equal(reuse.status, 200); assert.equal(reuse.value.reusable, false);
  assert.deepEqual(await readFile(join(f.source, 'selected.png')), f.original);
  const denied = await f.request('/api/mcp/assets/search', {}); assert.equal(denied.status, 405);
  await f.app.close(); assert.ok(f.events.indexOf('mcpComposers') < f.events.indexOf('mcpImageEditSave')); assert.ok(f.events.indexOf('mcpImageEditSave') < f.events.indexOf('comfy')); assert.ok(f.events.indexOf('comfy') < f.events.indexOf('gallery'));
});

test('native edit masks use their exact 3 MiB body allowance without enlarging older Composer requests', async t => {
  const f = await fixture(t, { fakeEngines: true });
  // Invalid source data must reach the owner validator rather than being
  // rejected by the former 256 KiB transport cap. No generation is admitted.
  const payload = { environmentId, requestId, maskDataUrl: 'data:image/png;base64,' + 'A'.repeat(300 * 1024) };
  const native = await f.request('/api/mcp-composers/image-edit-native/generate', payload);
  assert.equal(native.status, 400, JSON.stringify(native));
  const legacy = await f.request('/api/mcp-composers/image-edit/generate', payload);
  assert.equal(legacy.status, 413);
  const oversized = await f.request('/api/mcp-composers/image-edit-native/generate', { ...payload, maskDataUrl: 'A'.repeat(3 * 1024 * 1024) });
  assert.equal(oversized.status, 413);
  assert.equal(f.calls.filter(item => item[0] === 'generate').length, 0);
});

test('server wires all existing Composer ports and saves the materialized edit while accepting full supported Unicode lyrics', async t => {
  const f = await fixture(t, { fakeEngines: true });
  for (const kind of ['video', 'music', 'image-edit', 'voice']) {
    const catalog = await f.request(`/api/mcp-composers/${kind}/catalog${kind === 'voice' ? '' : '?environmentId=' + environmentId}`); assert.equal(catalog.status, 200, JSON.stringify(catalog));
  }
  const input = {
    video: { environmentId, requestId, sourceAssetId: f.assetId, settings: { recipeId: 'fixture-video', prompt: '고양이가 천천히 걷는다', frames: 361 } },
    music: { environmentId, requestId, settings: { recipeId: 'ace-step-1.5', style: 'Korean pop', lyrics: '가나다라마바사'.repeat(1600) } },
    'image-edit': { environmentId, requestId, assetId: f.assetId, selection: { x: 1, y: 1, width: 10, height: 12 }, settings: { engine: 'flux3-reference-edit', operation: 'modify', replacementPrompt: 'A blue cup' } },
    voice: { requestId, kind: 'tts', settings: { modelId: 'qwen3-tts-custom-voice', text: '안녕하세요', language: 'Korean', voice: 'sohee' } },
  };
  for (const [kind, body] of Object.entries(input)) {
    const generated = await f.request(`/api/mcp-composers/${kind}/generate`, body); assert.equal(generated.status, 202, JSON.stringify(generated)); assert.equal(generated.value.status, 'complete');
    const query = kind === 'voice' ? '' : '?environmentId=' + environmentId;
    assert.equal((await f.request(`/api/mcp-composers/${kind}/jobs/${requestId}${query}`)).status, 200);
    const save = { requestId, ...(kind === 'voice' ? {} : { environmentId }), ...(['video', 'music'].includes(kind) ? { fileIndex: 0 } : {}) };
    const saved = await f.request(`/api/mcp-composers/${kind}/save`, save); assert.equal(saved.status, 200, JSON.stringify(saved)); assert.ok(saved.value.asset.assetId);
    const repeated = await f.request(`/api/mcp-composers/${kind}/save`, save); assert.equal(repeated.value.asset.assetId, saved.value.asset.assetId);
    const replay = await f.request(`/api/mcp-composers/${kind}/generate`, body); assert.equal(replay.status, 202); assert.equal(replay.value.nativeId, generated.value.nativeId);
    if (kind === 'image-edit') {
      const registered = await f.app.gallery.detail(saved.value.asset.assetId); assert.deepEqual(await readFile(registered.path), f.result);
      assert.notDeepEqual(await readFile(registered.path), f.original); assert.equal((await sharp(await readFile(registered.path)).metadata()).hasAlpha, true);
    }
  }
  assert.equal(f.calls.filter(item => item[0] === 'generate').length, 3); assert.equal(f.calls.filter(item => item[0] === 'voice-submit').length, 1);
  assert.equal(f.calls.find(item => item[0] === 'generate' && item[1] === 'music')[3].settings.lyrics, input.music.settings.lyrics);
  assert.ok(f.calls.some(item => item[0] === 'native-save' && item[1].endsWith('/video/jobs/native-video/asset')));
  assert.ok(f.calls.some(item => item[0] === 'native-save' && item[1].endsWith('/music/jobs/native-music/asset')));
  assert.deepEqual(await readdir(f.captures.saver.outputDirectory), [requestId + '.png']);
  assert.deepEqual(await readFile(join(f.source, 'selected.png')), f.original);
});

test('new MCP startup failure closes created adapters before their Gallery and Comfy dependencies', async () => {
  const { parent, directory } = await rootDirectory(), events = [], failure = new Error('Synthetic MCP Composer startup failure');
  try {
    await assert.rejects(createApp({ dataDir: join(directory, 'data'), appRoot: join(directory, 'product'), civitaiOptions: { fetchImpl: offline }, serviceFactories: {
      gallery: async options => track(await createGalleryService(options), 'gallery', events),
      comfy: async options => track(await createComfyService(options), 'comfy', events),
      mcpAssets: options => track(createMcpAssets(options), 'mcpAssets', events),
      mcpImageEditSave: async options => track(await createMcpImageEditSave(options), 'mcpImageEditSave', events),
      mcpComposers: () => { throw failure; },
    } }), error => error === failure);
    assert.deepEqual(events, ['mcpImageEditSave', 'mcpAssets', 'comfy', 'gallery']);
  } finally { assert.ok(resolve(directory).startsWith(resolve(parent) + sep)); await rm(directory, { recursive: true, force: true }); }
});
