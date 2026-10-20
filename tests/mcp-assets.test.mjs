import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rename, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import sharp from 'sharp';
import { createGalleryService } from '../backend/gallery.mjs';
import { createMcpAssets, MCP_ASSET_MEDIA_CHUNK_BYTES, MCP_ASSET_MEDIA_MAX_BYTES } from '../backend/mcp-assets.mjs';
import { createAssetTools } from '../mcp/asset-tools.mjs';
import { createMcpComposers } from '../backend/mcp-composers.mjs';
import { assetSearch, assetDetail, assetReuse, assetPreview } from '../mcp/asset-projections.mjs';
import { voiceAudioGeneration } from '../backend/voice-assets.mjs';
import { composerSchemas } from '../mcp/composer-tools.mjs';
import { nativeVoiceRequestSchema } from '../backend/native-composer-contracts.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';

const archive = () => ({ version: 1, kind: 'image', settings: { recipeId: 'flux-3-image-klein', prompt: '서점에 앉은 고양이', negativePrompt: '', width: 1024, height: 1024,
  modelName: 'flux/model.safetensors', clipName1: 'qwen.safetensors', clipName2: '', vaeName: 'vae.safetensors', generation: { seed: 7, steps: 4, cfg: 1, sampler: 'euler', scheduler: 'simple' },
  includeRefiner: false, includeUpscale: false, output: { format: 'png', quality: 95, pngCompression: 4, embedWorkflow: true, subfolder: 'private-output' } } });
const raw = (type = 'image') => ({ id: 'image_fixture', sourceId: 'gallery_source_fixture', name: 'fixture', file: 'fixture.png', mediaType: type, format: type === 'image' ? 'png' : type === 'video' ? 'mp4' : 'wav',
  width: 1024, height: 1024, availability: 'available', path: 'C:/private/file', sourcePath: 'C:/private', folder: 'private-folder', relativePath: 'private/file',
  summary: { secret: 'raw-secret' }, metadataStatus: 'available', metadata: { positive: '원본 프롬프트', negative: 'blur', raw: { private: true }, workflow: { extra: { awiw_composer: archive() } }, promptGraph: { private: true } },
  relations: [{ credential: 'sk-private' }] });
const route = (operation, query = {}, id = 'image_fixture') => ({ method: 'GET', path: `/api/mcp/assets/${operation}${operation === 'search' ? '' : '/' + id}`, query });

test('read tools use fixed operations and validate bounded selectors before HTTP', async () => {
  const calls = [], tools = createAssetTools({ request: async (request, options) => { calls.push({ request, options }); return request.path.endsWith('/search') ? { items: [raw()], total: 1, offset: 0, limit: 20 } : raw(); } });
  assert.deepEqual(tools.map(item => item.name), ['awiw_assets_search', 'awiw_asset_get', 'awiw_asset_reuse_settings', 'awiw_asset_preview']);
  for (const tool of tools) assert.equal(tool.annotations.readOnlyHint, true);
  const result = await tools[0].execute({ query: '고양이', mediaType: 'image', sourceId: 'gallery_source_fixture' });
  assert.equal(result.items[0].assetId, 'image_fixture'); assert.doesNotMatch(JSON.stringify(result), /private|raw-secret|promptGraph|credential/);
  assert.deepEqual(calls[0].request, { path: '/api/mcp/assets/search', query: { query: '고양이', mediaType: 'image', sourceId: 'gallery_source_fixture', offset: 0, limit: 20, availability: 'all' } });
  for (const [tool, input] of [[tools[0], { path: 'C:/private' }], [tools[0], { limit: 51 }], [tools[0], { mediaType: 'models' }], [tools[1], { assetId: '../secret' }], [tools[2], { assetId: 'image_fixture', destination: 'C:/private' }], [tools[3], { assetId: 'image_fixture', url: 'https://example.test' }]]) await assert.rejects(tool.execute(input));
  assert.equal(calls.length, 1);
});

test('asset projections strip paths/raw graphs and remain stable through owner and transport projection', () => {
  const search = assetSearch({ items: [raw()], total: 1, offset: 0, limit: 20, folders: [{ path: 'private-folder' }] });
  assert.deepEqual(assetSearch(search), search);
  const detail = assetDetail({ ...raw(), text: { prompt: '선택한 프롬프트', secret: 'private' }, reusableSettings: true }, { includeText: true });
  assert.deepEqual(assetDetail(detail, { includeText: true }), detail);
  assert.equal(assetDetail(detail).text, undefined);
  const reused = assetReuse({ ...raw(), fileVerified: true, reusable: true, kind: 'image', settings: { ...archive().settings, modelName: 'C:/private/model' } });
  assert.equal(reused.settings.modelName, undefined); assert.equal(reused.settings.output, undefined);
  assert.deepEqual(assetReuse(reused), reused); assert.equal(reused.settingsScope, 'bounded-authoring-fields');
  assert.doesNotMatch(JSON.stringify([search, detail, reused]), /C:\/private|raw-secret|sk-private|private-folder|promptGraph/);
  for (const preview of [{ mimeType: 'image/svg+xml', data: 'YWJj', width: 1, height: 1 }, { mimeType: 'image/webp', data: 'YWJj', width: 769, height: 2 }, { mimeType: 'image/webp', data: 'a'.repeat(350001), width: 1, height: 1 }]) assert.deepEqual(assetPreview({ assetId: 'image_fixture', preview }), {});
});

test('owner separates summary, explicit selected text, exact recorded reuse and no-recipe cases', async () => {
  const calls = [], details = raw(); let closed = 0;
  const gallery = { listImages: value => { calls.push(['list', value]); return { items: [details], total: 1, offset: value.offset, limit: value.limit }; }, detail: async (id, options) => { calls.push(['detail', id, options]); return details; },
    handle: async input => { calls.push(['file', input]); return { file: { handle: { close: async () => { closed++; } } } }; }, readImageForEdit: async () => { throw new Error('not called'); } };
  const api = createMcpAssets({ gallery });
  const summary = (await api.handle(route('search', { query: '고양이', mediaType: 'image', offset: '0', limit: '1' }))).data;
  assert.equal(summary.items.length, 1); assert.equal(calls[0][1].q, '고양이');
  const plain = (await api.handle(route('get'))).data; assert.equal(plain.text, undefined); assert.equal(plain.reusableSettings, true);
  const selected = (await api.handle(route('get', { includeText: 'true' }))).data; assert.equal(selected.text.prompt, '원본 프롬프트');
  const reuse = (await api.handle(route('reuse'))).data; assert.equal(reuse.kind, 'image'); assert.equal(reuse.settings.prompt, archive().settings.prompt); assert.equal(reuse.fileVerified, true); assert.equal(closed, 1);
  details.metadata.workflow = { nodes: [{ class_type: 'private' }] }; details.metadata.promptGraph = { an_image_generator: {} };
  const absent = (await api.handle(route('reuse'))).data; assert.equal(absent.reusable, false); assert.equal(absent.reasonCode, 'no-recorded-authoring-settings');
  assert.ok(calls.filter(item => item[0] === 'detail').every(item => item[2].remote === false));
  assert.equal(await api.handle({ method: 'POST', path: '/api/other' }), null);
  for (const request of [{ method: 'POST', path: '/api/mcp/assets/search' }, route('search', { folder: 'C:/private' }), route('search', { limit: 100 }), route('get', { includeText: 'yes' }), route('reuse', { path: 'C:/private' }), { method: 'GET', path: '/api/mcp/assets/preview/../private' }]) await assert.rejects(api.handle(request), error => [400, 404, 405].includes(error.statusCode));
});

test('recorded Video, Music and Voice settings are bounded and do not expose file-backed references', async () => {
  const details = raw('video');
  const gallery = { listImages() {}, detail: async () => details, handle: async () => ({ file: { handle: { close: async () => {} } } }), readImageForEdit() {} };
  const api = createMcpAssets({ gallery });
  details.videoGeneration = { environmentId: 'env', promptId: 'run', settings: { recipeId: 'minimax-h3', prompt: '계속 걷는다', sourceId: 'private-source', models: { primary: 'h3.safetensors', vae: 'C:/private/vae' }, output: { folder: 'C:/private' } } };
  const video = (await api.handle(route('reuse'))).data; assert.equal(video.kind, 'video'); assert.equal(video.settings.models.primary, 'h3.safetensors');
  details.mediaType = 'audio'; details.musicGeneration = { settings: { recipeId: 'ace-step-1.5', lyrics: '노래 가사', style: 'rock', folder: 'C:/private', providerToken: 'private-secret' } };
  const music = (await api.handle(route('reuse'))).data; assert.equal(music.kind, 'music'); assert.equal(music.settings.lyrics, '노래 가사');
  details.voiceGeneration = { kind: 'voice', settings: { modelId: 'cosyvoice3-0.5b', text: '안녕하세요', referenceSourceId: 'private-reference', seed: 2 },
    referenceSource: { id: 'private-reference', presetId: 'ko-male', uploadId: 'private-upload', url: 'private-url' } };
  const voice = (await api.handle(route('reuse'))).data; assert.equal(voice.kind, 'voice'); assert.equal(voice.settings.text, '안녕하세요');
  assert.deepEqual(voice.referenceInput, { kind: 'preset', presetId: 'ko-male' });
  assert.doesNotMatch(JSON.stringify([video, music, voice]), /private|sourceId.*private|providerToken|"output":/);
});

test('Cosy recorded preset, asset and cache references survive owner and MCP projections as existing Voice inputs', async () => {
  const requestId = '019a021b-65db-7000-8000-111111111111', sourceId = 'a013f36d-39c5-4bfe-ad18-cf2d2477b8d7', revision = 'b'.repeat(64);
  const referenceText = '원래 녹음의 정확한 말입니다. '.repeat(100), details = raw('audio');
  const gallery = { listImages() {}, detail: async () => details, handle: async () => ({ file: { handle: { close: async () => {} } } }), readImageForEdit() {} };
  const api = createMcpAssets({ gallery }), tool = createAssetTools({ request: async request => (await api.handle({ method: 'GET', ...request })).data })
    .find(item => item.name === 'awiw_asset_reuse_settings');
  const sharedSource = { id: sourceId, uploadId: 'private-upload', revision, name: 'private-name.wav', url: 'https://private.test/audio', path: 'C:/private/reference.wav' };
  for (const [source, referenceInput] of [
    [{ ...sharedSource, presetId: 'ko-male', assetId: 'image_other' }, { kind: 'preset', presetId: 'ko-male' }],
    [{ ...sharedSource, assetId: 'image_original_reference' }, { kind: 'cached-source', sourceId, revision }],
    [{ ...sharedSource, assetId: 'C:/private/changed-reference.wav' }, { kind: 'cached-source', sourceId, revision }],
    [{ assetId: 'image_original_reference', revision, uploadId: 'private-upload', path: 'C:/private/reference.wav' }, { kind: 'asset', assetId: 'image_original_reference', revision }],
    [sharedSource, { kind: 'cached-source', sourceId, revision }],
  ]) {
    details.voiceGeneration = voiceAudioGeneration({ id: requestId, settings: { modelId: 'cosyvoice3-0.5b', text: '수정한 문장입니다.', language: 'Korean', seed: 2,
      format: 'wav', ...(source.id ? { referenceSourceId: sourceId } : {}), referenceText } }, source);
    const original = structuredClone(details.voiceGeneration), owner = (await api.handle(route('reuse'))).data;
    const reused = await tool.execute({ assetId: 'image_fixture' });
    assert.deepEqual(reused, owner); assert.equal(reused.reusable, true); assert.equal(reused.fileVerified, true);
    assert.deepEqual(reused.referenceInput, referenceInput); assert.deepEqual(assetReuse(assetReuse(reused)), reused);
    assert.equal(reused.settings.referenceText, referenceText, 'the exact reference words must not be truncated at 500 characters');
    assert.equal(reused.settings.referenceSourceId, undefined); assert.equal(reused.inputReference.assetId, 'image_fixture');
    assert.doesNotMatch(JSON.stringify(reused), /private|uploadId|https:|referenceSourceId/);
    const { format, ...settings } = reused.settings;
    if (referenceInput.kind === 'cached-source') {
      const native = nativeVoiceRequestSchema.parse({ requestId, kind: 'tts', settings: reused.settings, referenceSourceId: referenceInput.sourceId });
      assert.equal(native.referenceSourceId, sourceId);
    } else {
      const input = composerSchemas.voice.parse({ requestId, kind: 'tts', settings,
        ...(referenceInput.kind === 'preset' ? { presetId: referenceInput.presetId } : { referenceAssetId: referenceInput.assetId }) });
      assert.equal(input[referenceInput.kind === 'preset' ? 'presetId' : 'referenceAssetId'], referenceInput.kind === 'preset' ? 'ko-male' : 'image_original_reference');
    }
    assert.deepEqual(details.voiceGeneration, original, 'reading reference inputs cannot modify saved authoring metadata');
  }
  details.voiceGeneration.referenceSource = undefined;
  assert.deepEqual((await tool.execute({ assetId: 'image_fixture' })).referenceInput, { kind: 'cached-source', sourceId, revision }, 'older source provenance remains reusable');
});

test('Cosy without a safe matching recorded reference is not advertised as reusable', async () => {
  const sourceId = 'a013f36d-39c5-4bfe-ad18-cf2d2477b8d7', details = raw('audio');
  const gallery = { listImages() {}, detail: async () => details, handle: async () => ({ file: { handle: { close: async () => {} } } }), readImageForEdit() {} };
  const api = createMcpAssets({ gallery });
  for (const source of [undefined, {}, { id: sourceId, presetId: 'unknown-preset' }, { assetId: 'C:/private/file.wav' },
    { assetId: 'https://private.test/audio' }, { id: 'private-cache-path' }, { id: 'b013f36d-39c5-4bfe-ad18-cf2d2477b8d7', presetId: 'ko-male' }]) {
    details.voiceGeneration = { kind: 'voice', settings: { modelId: 'cosyvoice3-0.5b', text: '수정한 말', referenceText: '원래 말',
      ...(!source?.assetId ? { referenceSourceId: sourceId } : {}) }, referenceSource: source };
    const result = (await api.handle(route('reuse'))).data;
    assert.equal(result.reusable, false); assert.equal(result.reasonCode, 'voice-reference-unavailable');
    assert.equal(result.referenceInput, undefined); assert.equal(result.settings, undefined); assert.deepEqual(assetReuse(result), result);
    assert.equal((await api.handle(route('get'))).data.reusableSettings, false);
    assert.doesNotMatch(JSON.stringify(result), /private|uploadId|referenceSourceId/);
  }
  details.voiceGeneration = { kind: 'voice', settings: { model: 'Fun-CosyVoice3-0.5B-2512', text: '말' } };
  assert.equal((await api.handle(route('reuse'))).data.reusable, false, 'the existing Cosy model alias also requires its reference');
  details.voiceGeneration = { kind: 'voice', settings: { modelId: 'qwen3-tts-custom-voice', text: '내장 목소리', voice: 'sohee', language: 'Korean', seed: 3 }, referenceSource: { presetId: 'unknown-preset' } };
  const qwen = (await api.handle(route('reuse'))).data;
  assert.equal(qwen.reusable, true); assert.equal(qwen.referenceInput, undefined); assert.equal(qwen.settings.voice, 'sohee');
  assert.equal((await api.handle(route('get'))).data.reusableSettings, true); assert.deepEqual(assetReuse(qwen), qwen);
});

test('Voice reference projection rejects arbitrary identities and strips non-input source fields repeatedly', () => {
  const base = { ...raw('audio'), kind: 'voice', reusable: true, settings: { modelId: 'cosyvoice3-0.5b', text: '문장', referenceText: '녹음' } };
  for (const referenceInput of [{ kind: 'preset', presetId: '../ko-male' }, { kind: 'asset', assetId: '/private/ref' },
    { kind: 'cached-source', sourceId: 'not-a-uuid' }, { kind: 'url', url: 'https://private.test' }]) {
    const value = assetReuse({ ...base, referenceInput }); assert.equal(value.reusable, false); assert.deepEqual(assetReuse(value), value);
  }
  const value = assetReuse({ ...base, referenceInput: { kind: 'asset', assetId: 'image_reference', revision: 'C:/private/revision', uploadId: 'private-upload', url: 'https://private.test' } });
  assert.deepEqual(value.referenceInput, { kind: 'asset', assetId: 'image_reference' }); assert.equal(value.reusable, true);
  assert.deepEqual(assetReuse(assetReuse(value)), value); assert.doesNotMatch(JSON.stringify(value), /private|uploadId|https:/);
});

test('typed image-edit authoring metadata supports bounded reuse without interpreting arbitrary graphs', async () => {
  const details = raw(), settings = { engine: 'flux3-reference-edit', operation: 'modify', replacementPrompt: 'Warm amber lighting', scenePrompt: '', seed: 42, steps: 16,
    maskExpansion: 3, feather: 1, contextPadding: null, sourceFile: 'C:/private/source.png', maskFile: 'C:/private/mask.png', filenamePrefix: 'private-output' };
  details.metadata.workflow.extra.awiw_composer = { version: 1, kind: 'image-edit', settings };
  const gallery = { listImages() {}, detail: async () => details, handle: async () => ({ file: { handle: { close: async () => {} } } }), readImageForEdit() {} };
  const api = createMcpAssets({ gallery });
  const value = (await api.handle(route('reuse'))).data; assert.equal(value.reusable, true); assert.equal(value.kind, 'image-edit'); assert.equal(value.selectionRequired, true);
  assert.equal(value.settings.engine, 'flux3-reference-edit'); assert.equal(value.settings.replacementPrompt, 'Warm amber lighting'); assert.equal(value.settings.steps, 16);
  assert.equal(value.settingsEvidence, 'recorded-authoring-settings'); assert.doesNotMatch(JSON.stringify(value), /private|sourceFile|maskFile|filenamePrefix/);
  assert.deepEqual(assetReuse(value), value);
  for (const patch of [{ contextPadding: 0 }, { steps: 0 }, { controlStrength: .7 }, { engine: 'invented' }, { replacementPrompt: '' }]) {
    details.metadata.workflow.extra.awiw_composer.settings = { ...settings, ...patch };
    assert.equal((await api.handle(route('reuse'))).data.reusable, false);
  }
  details.metadata.workflow.extra.awiw_composer = { version: 1, kind: 'invented', settings };
  details.metadata.promptGraph = { edit: { class_type: 'Anythingwhatiwant_ImageEdit', inputs: settings } };
  assert.equal((await api.handle(route('reuse'))).data.reusable, false);
});

test('exact complete image-edit save receipt restores safe reuse after restart without rewriting media or journal', async t => {
  const parent = await ensureDevelopmentDirectory(process.cwd(), 'partner-assets-2026-10-19', 'receipt-fixtures'), directory = await mkdtemp(join(parent, 'fixture-'));
  const statePath = join(directory, 'state.json'), settings = { engine: 'flux3-reference-edit', operation: 'modify', replacementPrompt: 'Warm amber lighting', seed: 42, steps: 16,
    sourceId: 'private-source', maskDataUrl: 'private-mask', output: { path: 'C:/private' } };
  const state = { version: 1, requests: [{ kind: 'image-edit', requestId: '019a021b-65db-7000-8000-111111111111', environmentId: 'fixture-env',
    fingerprint: 'a'.repeat(64), status: 'complete', nativeId: 'native-fixture', settings, asset: { assetId: 'image_fixture', sourceId: 'source_fixture' } }] };
  await writeFile(statePath, JSON.stringify(state)); const before = await readFile(statePath);
  let owner = await createMcpComposers({ directory });
  t.after(async () => { await owner.close(); assert.ok(resolve(directory).startsWith(resolve(parent) + sep)); await rm(directory, { recursive: true, force: true }); });
  const details = raw(); details.metadata = { positive: '', workflow: null, promptGraph: null };
  const gallery = { listImages() {}, detail: async () => details, handle: async () => ({ file: { handle: { close: async () => {} } } }), readImageForEdit() {} };
  let api = createMcpAssets({ gallery, readRecordedComposerAsset: id => owner.recordedAssetSettings(id) });
  const first = (await api.handle(route('reuse'))).data;
  assert.equal(first.reusable, true); assert.equal(first.settingsEvidence, 'retained-composer-save-receipt'); assert.equal(first.settings.replacementPrompt, 'Warm amber lighting');
  assert.doesNotMatch(JSON.stringify(first), /private|maskDataUrl|sourceId.*private|"output":/);
  await owner.close(); owner = await createMcpComposers({ directory }); api = createMcpAssets({ gallery, readRecordedComposerAsset: id => owner.recordedAssetSettings(id) });
  assert.deepEqual((await api.handle(route('reuse'))).data, first);
  details.id = 'image_unknown'; assert.equal((await api.handle(route('reuse', {}, 'image_unknown'))).data.reusable, false);
  assert.deepEqual(await readFile(statePath), before, 'pure reuse cannot update the journal or media');
});

async function fixture(t) {
  const base = await ensureDevelopmentDirectory(process.cwd(), 'partner-assets-2026-10-19', 'fixtures'), directory = await mkdtemp(join(base, 'gallery-'));
  const source = join(directory, 'images'); await mkdir(source);
  const original = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#3a82b8' } }).png().toBuffer();
  await writeFile(join(source, 'selected.png'), original);
  const gallery = await createGalleryService({ dataDir: join(directory, 'data'), preparationDelayMs: 60000 });
  const registered = await gallery.addSource(source); await gallery.waitForScans();
  const assetId = gallery.listImages().items[0].id, api = createMcpAssets({ gallery });
  t.after(async () => { await gallery.close(); assert.ok(resolve(directory).startsWith(resolve(base) + sep)); await rm(directory, { recursive: true, force: true }); });
  return { directory, source, original, gallery, registered, assetId, api };
}

test('real registered image preview is bounded, metadata-free and preserves the original', async t => {
  const f = await fixture(t), result = (await f.api.handle(route('preview', {}, f.assetId))).data;
  assert.equal(result.fileVerified, true); assert.equal(result.preview.mimeType, 'image/webp');
  assert.ok(result.preview.width <= 768 && result.preview.height <= 768 && result.preview.bytes <= 256 * 1024);
  const preview = Buffer.from(result.preview.data, 'base64'), metadata = await sharp(preview).metadata();
  assert.equal(metadata.format, 'webp'); assert.equal(metadata.exif, undefined); assert.equal(metadata.xmp, undefined);
  assert.deepEqual(await readFile(join(f.source, 'selected.png')), f.original);
  assert.ok(assetPreview(result).preview.data);
  await writeFile(join(f.source, 'selected.png'), Buffer.from('replaced'));
  await assert.rejects(f.api.handle(route('preview', {}, f.assetId)), error => error.statusCode === 409);
});

test('moved or replaced roots are rejected without declaring missing metadata', async t => {
  const f = await fixture(t); await f.gallery.detail(f.assetId);
  await rename(f.source, f.source + '-moved'); await mkdir(f.source); await writeFile(join(f.source, 'selected.png'), f.original);
  await assert.rejects(f.api.handle(route('preview', {}, f.assetId)), error => error.statusCode === 409);
  await assert.rejects(f.api.handle(route('reuse', {}, f.assetId)), error => error.statusCode === 409);
  assert.equal((await f.api.handle(route('get', {}, f.assetId))).data.availabilityEvidence, 'saved-index');
});

test('preview rejects non-image, malformed raster and cancelled work without content leakage', async () => {
  const detail = raw('video'), controller = new AbortController(); let read = 0;
  const gallery = { listImages() {}, detail: async () => detail, handle() {}, readImageForEdit: async () => { read++; return { buffer: Buffer.from('<svg>private</svg>') }; } };
  const api = createMcpAssets({ gallery });
  await assert.rejects(api.handle(route('preview')), { statusCode: 400 }); assert.equal(read, 0);
  detail.mediaType = 'image'; await assert.rejects(api.handle(route('preview'))); assert.equal(read, 1);
  controller.abort(); await assert.rejects(api.handle({ ...route('preview'), signal: controller.signal }), { statusCode: 499 }); assert.equal(read, 1);
});

function mediaFixture({ mediaType = 'video', mimeType = 'video/mp4', bytes = Buffer.from('recorded-media-payload'), size = bytes.length, partialBytes = Infinity, statAfter, onRead, fileError, detailError } = {}) {
  const state = { opened: 0, closed: 0, read: 0, details: [], files: [] }, detail = raw(mediaType);
  const stat = { dev: 2n, ino: 3n, size: BigInt(size), mtimeNs: 4n, ctimeNs: 5n, isFile: () => true };
  const gallery = { listImages() {}, readImageForEdit() { throw new Error('No still-image read is expected.'); },
    async detail(id, options) { state.details.push({ id, options }); if (detailError) throw detailError; return detail; },
    async handle(input) {
      state.files.push(input); if (fileError) throw fileError; state.opened++;
      let stats = 0;
      return { file: { mime: mimeType, handle: {
        async stat(options) { assert.equal(options.bigint, true); return ++stats > 1 && statAfter ? statAfter(stat) : stat; },
        async read(buffer, offset, length, position) {
          state.read++; onRead?.();
          const count = Math.min(length, partialBytes, Math.max(0, bytes.length - position));
          bytes.copy(buffer, offset, position, position + count); return { bytesRead: count, buffer };
        },
        async close() { state.closed++; },
      } } };
    },
  };
  return { api: createMcpAssets({ gallery }), state, detail, stat, bytes };
}

test('media reads use only exact registered Gallery originals and bounded revision-pinned chunks', async () => {
  const bytes = Buffer.alloc(MCP_ASSET_MEDIA_CHUNK_BYTES + 17, 93), f = mediaFixture({ bytes, partialBytes: 4096 });
  const info = (await f.api.handle(route('media-info'))).data;
  assert.equal(info.assetId, 'image_fixture'); assert.equal(info.mediaType, 'video'); assert.equal(info.mimeType, 'video/mp4');
  assert.equal(info.bytes, bytes.length); assert.equal(info.chunkBytes, 1024 * 1024); assert.match(info.revision, /^[a-f0-9]{64}$/);
  assert.equal(f.state.closed, 1); assert.equal(f.state.read, 0);
  const first = (await f.api.handle(route('media-chunk', { revision: info.revision, offset: '0' }))).data;
  assert.equal(first.length, MCP_ASSET_MEDIA_CHUNK_BYTES); assert.equal(first.nextOffset, MCP_ASSET_MEDIA_CHUNK_BYTES);
  assert.equal(first.data.length, 4 * Math.ceil(MCP_ASSET_MEDIA_CHUNK_BYTES / 3));
  const metadata = { assetId: first.assetId, revision: first.revision, offset: first.offset, length: first.length };
  const appResponse = { content: [{ type: 'text', text: JSON.stringify({ data: metadata }) }], structuredContent: { data: metadata },
    _meta: { awiwMediaChunk: { ...metadata, data: first.data } } };
  const responseBytes = Buffer.byteLength(JSON.stringify(appResponse));
  assert.equal(first.data.length, 1398104);
  assert.ok(Buffer.byteLength(JSON.stringify(first)) < 4_000_000, 'backend JSON must fit the existing stdio HTTP client limit');
  assert.ok(responseBytes < 4_000_000 && responseBytes < 4 * 1024 * 1024, 'App-only _meta base64 must fit both existing MCP transport byte limits');
  assert.ok(!JSON.stringify(appResponse.content).includes(first.data) && !JSON.stringify(appResponse.structuredContent).includes(first.data), 'raw media stays outside model-visible fields');
  const second = (await f.api.handle(route('media-chunk', { revision: info.revision, offset: first.nextOffset, length: MCP_ASSET_MEDIA_CHUNK_BYTES }))).data;
  assert.equal(second.length, 17); assert.equal(second.nextOffset, null);
  assert.deepEqual(Buffer.concat([Buffer.from(first.data, 'base64'), Buffer.from(second.data, 'base64')]), bytes);
  assert.equal(f.state.opened, 3); assert.equal(f.state.closed, 3);
  assert.ok(f.state.details.every(row => row.options.remote === false));
  assert.ok(f.state.files.every(row => row.method === 'GET' && row.path === '/api/gallery/images/image_fixture/file'));
  assert.doesNotMatch(JSON.stringify([info, first, second]), /private|promptGraph|credential|sourcePath|relativePath/);
});

test('media reads support Gallery browser audio types while preserving the still-image preview boundary', async () => {
  for (const mimeType of ['audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/flac', 'audio/mp4', 'audio/aac']) {
    const f = mediaFixture({ mediaType: 'audio', mimeType });
    const info = (await f.api.handle(route('media-info'))).data;
    assert.equal(info.mimeType, mimeType); assert.equal(info.mediaType, 'audio'); assert.equal(f.state.closed, 1);
  }
  const still = mediaFixture({ mediaType: 'image' });
  await assert.rejects(still.api.handle(route('media-info')), { statusCode: 400 }); assert.equal(still.state.opened, 0);
  for (const mimeType of ['image/svg+xml', 'application/octet-stream', 'video/quicktime', 'video/x-msvideo', 'audio/mpeg']) {
    const f = mediaFixture({ mimeType });
    await assert.rejects(f.api.handle(route('media-info')), { statusCode: 400 }); assert.equal(f.state.closed, 1); assert.equal(f.state.read, 0);
  }
});

test('media routes reject paths, remote URLs, duplicate fields and invalid byte selectors before opening a file', async () => {
  const f = mediaFixture(), info = (await f.api.handle(route('media-info'))).data;
  const before = f.state.opened;
  const selectors = [{}, { offset: 0 }, { revision: 'bad', offset: 0 }, { revision: info.revision },
    ...[-1, 0.5, NaN, Infinity, '', '00', '0x10', '1e2', true, null, {}, [], Number.MAX_SAFE_INTEGER].map(offset => ({ revision: info.revision, offset })),
    ...[0, -1, 0.5, MCP_ASSET_MEDIA_CHUNK_BYTES + 1, '', true, null].map(length => ({ revision: info.revision, offset: 0, length })),
    { revision: info.revision, offset: 0, path: 'C:/private' }, { revision: info.revision, offset: 0, url: 'https://example.test' }];
  for (const query of selectors) await assert.rejects(f.api.handle(route('media-chunk', query)), { statusCode: 400 });
  for (const request of [route('media-info', { offset: 0 }), route('media-info', {}, '../private'), route('media-info', {}, '%2e%2e'),
    route('media-info', {}, 'https://example.test'), { ...route('media-chunk'), query: new URLSearchParams(`revision=${info.revision}&offset=0&offset=1`) }]) {
    await assert.rejects(f.api.handle(request), error => [400, 404].includes(error.statusCode));
  }
  await assert.rejects(f.api.handle({ ...route('media-info'), method: 'POST' }), { statusCode: 405 });
  assert.equal(f.state.opened, before);
});

test('media revisions detect replacement and truncation and always close the current handle', async () => {
  const f = mediaFixture(), info = (await f.api.handle(route('media-info'))).data;
  f.stat.ino = 8n;
  await assert.rejects(f.api.handle(route('media-chunk', { revision: info.revision, offset: 0 })), { statusCode: 409 });
  assert.equal(f.state.closed, 2); assert.equal(f.state.read, 0);
  for (const field of ['size', 'mtimeNs', 'ctimeNs']) {
    const changed = mediaFixture({ statAfter: stat => ({ ...stat, [field]: stat[field] + 1n }) });
    const before = (await changed.api.handle(route('media-info'))).data;
    await assert.rejects(changed.api.handle(route('media-chunk', { revision: before.revision, offset: 0 })), { statusCode: 409 });
    assert.equal(changed.state.closed, 2);
  }
  const truncated = mediaFixture({ size: 100 });
  const known = (await truncated.api.handle(route('media-info'))).data;
  await assert.rejects(truncated.api.handle(route('media-chunk', { revision: known.revision, offset: 0 })), { statusCode: 409 });
  assert.equal(truncated.state.closed, 2);
  const end = mediaFixture(), current = (await end.api.handle(route('media-info'))).data;
  await assert.rejects(end.api.handle(route('media-chunk', { revision: current.revision, offset: current.bytes })), { statusCode: 416 });
  assert.equal(end.state.closed, 2);
});

test('media size, unavailable files, wrong identity and cancellation never become successful reads', async () => {
  for (const size of [0, MCP_ASSET_MEDIA_MAX_BYTES + 1]) {
    const f = mediaFixture({ size });
    await assert.rejects(f.api.handle(route('media-info')), { statusCode: 413 }); assert.equal(f.state.closed, 1); assert.equal(f.state.read, 0);
  }
  const wrong = mediaFixture(); wrong.detail.id = 'image_other';
  await assert.rejects(wrong.api.handle(route('media-info')), { statusCode: 409 }); assert.equal(wrong.state.opened, 0);
  for (const statusCode of [403, 404, 409]) {
    const f = mediaFixture({ fileError: Object.assign(new Error('Owner is unavailable.'), { statusCode }) });
    await assert.rejects(f.api.handle(route('media-info')), { statusCode }); assert.equal(f.state.opened, 0);
  }
  const controller = new AbortController(), f = mediaFixture({ onRead: () => controller.abort() });
  const info = (await f.api.handle(route('media-info'))).data;
  await assert.rejects(f.api.handle({ ...route('media-chunk', { revision: info.revision, offset: 0 }), signal: controller.signal }), { statusCode: 499 });
  assert.equal(f.state.closed, 2);
  const stopped = mediaFixture();
  await assert.rejects(stopped.api.handle({ ...route('media-info'), signal: controller.signal }), { statusCode: 499 });
  assert.equal(stopped.state.opened, 0);
});

test('real Gallery audio bytes retain their registered identity and remain unchanged after chunk reads', async t => {
  const f = await fixture(t), pcm = Buffer.alloc(1600), wav = Buffer.alloc(44 + pcm.length);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(pcm.length, 40); pcm.copy(wav, 44);
  const filename = join(f.source, 'selected-audio.wav'); await writeFile(filename, wav);
  await f.gallery.scanSource(f.registered.id); await f.gallery.waitForScans();
  const asset = f.gallery.listImages({ mediaType: 'audio' }).items.find(item => item.file === 'selected-audio.wav');
  assert.ok(asset);
  const info = (await f.api.handle(route('media-info', {}, asset.id))).data;
  assert.equal(info.mediaType, 'audio'); assert.equal(info.mimeType, 'audio/wav'); assert.equal(info.bytes, wav.length);
  const chunk = (await f.api.handle(route('media-chunk', { revision: info.revision, offset: 0 }, asset.id))).data;
  assert.deepEqual(Buffer.from(chunk.data, 'base64'), wav); assert.equal(chunk.nextOffset, null);
  assert.deepEqual(await readFile(filename), wav);
  await rename(filename, filename + '.moved');
  await assert.rejects(f.api.handle(route('media-chunk', { revision: info.revision, offset: 0 }, asset.id)));
});
