import test from 'node:test';
import assert from 'node:assert/strict';
import { rm, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import sharp from 'sharp';
import { createAppAssetTools } from '../mcp/app-asset-tools.mjs';
import { createAwiwTools } from '../mcp/tools.mjs';
import { createComposerWorksService } from '../backend/composer-works.mjs';
import { createPromptsService } from '../backend/prompts.mjs';
import { createImagePostprocessingService } from '../backend/image-postprocessing.mjs';
import { createImagePostprocessingHdr } from '../backend/image-postprocessing-hdr.mjs';
import { composeDraftOutput, createDraft } from '../src/prompts-core.js';
import { ensureDevelopmentDirectory, assertUnlinkedPath, workspaceRoot } from '../tools/development-paths.mjs';

const toolsFor = http => new Map(createAppAssetTools(http).map(tool => [tool.name.replace('awiw_app_', ''), tool]));
const invoke = (tools, name, input = {}, options) => tools.get(name).execute(input, options);
const uuid = '11111111-1111-4111-8111-111111111111';
const assetId = 'image_' + uuid, sourceId = 'post_' + uuid, lutId = 'lut_' + 'a'.repeat(64);
const lookup = () => ({ calls: [], async request(request, options) { this.calls.push({ request, options }); return { ok: true, nonce: 'a'.repeat(64) }; } });

test('new named tools have unique names, exact effect metadata and no duplicate existing tool names', () => {
  const tools = createAppAssetTools(lookup()), existing = new Set(createAwiwTools(lookup()).map(tool => tool.name));
  assert.equal(new Set(tools.map(tool => tool.name)).size, tools.length);
  assert.ok(tools.length >= 40);
  for (const tool of tools) {
    assert.equal(existing.has(tool.name), false, tool.name);
    assert.match(tool.name, /^awiw_app_[a-z_]+$/);
    assert.deepEqual(Object.keys(tool.appEffect).sort(), ['action', 'confirmation', 'domain', 'summary']);
    assert.ok(['none', 'required'].includes(tool.appEffect.confirmation));
    assert.ok(tool.appEffect.summary.length > 10);
    assert.equal(typeof tool.annotations.readOnlyHint, 'boolean');
  }
  for (const name of ['asset_source_remove', 'asset_sources_register', 'components_register', 'asset_collection_delete', 'asset_missing_record_remove', 'asset_delete_apply', 'asset_move_apply', 'model_action_apply']) {
    assert.equal(toolsFor(lookup()).get(name).appEffect.confirmation, 'required', name);
  }
});

const mappings = [
  ['models_search', { query: 'qwen', purpose: 'voice' }, 'GET', '/api/model-assets', { q: 'qwen', purpose: 'voice', offset: 0, limit: 30, view: 'summary' }],
  ['model_get', { assetId: 'package:voice:cosyvoice3' }, 'GET', '/api/model-assets/package%3Avoice%3Acosyvoice3'],
  ['model_sources_list', { scope: 'components' }, 'GET', '/api/model-assets/sources', { scope: 'components' }],
  ['model_related_images', { assetId: 'model_one', limit: 7 }, 'GET', '/api/models/model_one/related-images', { offset: 0, limit: 7 }],
  ['model_hash', { assetId: 'model_one' }, 'POST', '/api/models/model_one/hash'],
  ['components_search', { query: 'vae' }, 'GET', '/api/components', { q: 'vae', offset: 0, limit: 30 }],
  ['components_discover', { environmentId: 'env_one' }, 'GET', '/api/components/discovery', { environmentId: 'env_one' }],
  ['components_register', { folders: [{ path: 'C:\\Models\\vae', kind: 'vae' }] }, 'POST', '/api/components/sources'],
  ['components_hashes', { action: 'pause', jobId: 'job_one' }, 'POST', '/api/components/hashes'],
  ['asset_sources_list', { library: 'model' }, 'GET', '/api/model-sources'],
  ['asset_sources_list', { library: 'media' }, 'GET', '/api/gallery/sources'],
  ['asset_sources_register', { library: 'model', paths: ['C:\\Models'], autoSync: false }, 'POST', '/api/model-sources/batch'],
  ['asset_sources_register', { library: 'media', paths: ['D:\\Photos'] }, 'POST', '/api/gallery/sources/batch'],
  ['asset_source_scan', { library: 'model', sourceId: 'source_one', action: 'resume' }, 'POST', '/api/model-sources/source_one/resume'],
  ['asset_source_scan', { library: 'media', sourceId: 'source_one', action: 'cancel' }, 'POST', '/api/gallery/sources/source_one/cancel'],
  ['asset_source_watch', { library: 'model', sourceId: 'source_one', enabled: false, debounceMs: 500 }, 'PUT', '/api/model-actions/watch'],
  ['asset_source_watch', { library: 'media', sourceId: 'source_one', enabled: true }, 'POST', '/api/gallery/sources/source_one/watch'],
  ['asset_source_remove', { library: 'media', sourceId: 'source_one' }, 'DELETE', '/api/gallery/sources/source_one'],
  ['asset_favorites_set', { assetIds: ['image_one', 'image_two'], favorite: false }, 'POST', '/api/gallery/batch'],
  ['asset_annotation_set', { assetId: 'image_one', notes: '한국어 설명' }, 'POST', '/api/gallery/images/image_one/annotation'],
  ['asset_collections_list', {}, 'GET', '/api/gallery/collections'],
  ['asset_collection_create', { name: '한국어 모음' }, 'POST', '/api/gallery/collections'],
  ['asset_collection_members', { collectionId: 'collection_one', assetIds: ['image_one'], mode: 'remove' }, 'POST', '/api/gallery/batch'],
  ['asset_collection_delete', { collectionId: 'collection_one' }, 'DELETE', '/api/gallery/collections/collection_one'],
  ['asset_missing_record_remove', { kind: 'model', assetId: 'model_one' }, 'DELETE', '/api/models/model_one/record'],
  ['asset_missing_record_remove', { kind: 'image', assetId: 'image_one' }, 'DELETE', '/api/gallery/images/image_one/record'],
  ['asset_delete_review', { items: [{ kind: 'image', assetId: 'image_one' }], deleteMetadata: true }, 'POST', '/api/asset-deletions/review'],
  ['asset_delete_apply', { reviewId: uuid, nonce: 'a'.repeat(64), mode: 'recycle' }, 'POST', '/api/asset-deletions/apply'],
  ['asset_move_destinations', { kind: 'model', sourceId: 'source_one', relativePath: 'LoRA' }, 'GET', '/api/asset-moves/destinations', { kind: 'model', sourceId: 'source_one', relativePath: 'LoRA' }],
  ['asset_move_review', { items: [{ kind: 'model', assetId: 'model_one' }], destination: { sourceId: 'source_two' } }, 'POST', '/api/asset-moves/review'],
  ['asset_move_apply', { reviewId: uuid, nonce: 'a'.repeat(64) }, 'POST', '/api/asset-moves/apply'],
  ['model_action_review', { modelId: 'model_one', action: 'rename', newName: 'New model' }, 'POST', '/api/model-actions/review'],
  ['model_action_review', { modelId: 'model_one', action: 'move', targetSourceId: 'source_two', targetFolder: 'diffusion' }, 'POST', '/api/model-actions/review'],
  ['model_restore_review', { operationId: uuid }, 'POST', '/api/model-actions/restore/review'],
  ['model_action_apply', { reviewId: uuid, nonce: 'a'.repeat(48) }, 'POST', '/api/model-actions/apply'],
  ['model_operations_list', {}, 'GET', '/api/model-actions/operations'],
  ['model_provenance_get', { assetId: 'model_one' }, 'GET', '/api/asset-provenance/models/model_one'],
  ['model_provenance_add', { assetId: 'model_one', url: 'https://huggingface.co/owner/model', official: false }, 'POST', '/api/asset-provenance/models/model_one/sources'],
  ['model_provenance_sync', { assetId: 'model_one', sourceId: 'source_one' }, 'POST', '/api/asset-provenance/models/model_one/sync'],
  ['model_provenance_primary', { assetId: 'model_one', sourceId: null }, 'POST', '/api/asset-provenance/models/model_one/primary'],
  ['model_provenance_unlink', { assetId: 'model_one', sourceId: 'source_one' }, 'DELETE', '/api/asset-provenance/models/model_one/sources/source_one'],
  ['asset_resources_resolve', { assetId: 'image_one' }, 'POST', '/api/gallery/images/image_one/resolve'],
  ['asset_model_lookup', { assetId: 'image_one', force: false }, 'POST', '/api/gallery/images/image_one/model-lookup'],
  ['asset_model_link', { assetId: 'image_one', referenceKey: 'a'.repeat(64), modelLinksRevision: 'b'.repeat(64), versionId: 7, fileId: 8 }, 'POST', '/api/gallery/images/image_one/model-links'],
  ['asset_model_unlink', { assetId: 'image_one', referenceKey: 'a'.repeat(64), modelLinksRevision: 'b'.repeat(64) }, 'DELETE', '/api/gallery/images/image_one/model-links'],
  ['postprocess_source_create', { assetId }, 'POST', '/api/image-postprocessing/sources'],
  ['postprocess_source_get', { sourceId }, 'GET', `/api/image-postprocessing/sources/${sourceId}`],
  ['postprocess_luts_list', {}, 'GET', '/api/image-postprocessing/luts'],
  ['postprocess_lut_import', { name: 'look.cube', content: 'LUT_3D_SIZE 2\n0 0 0' }, 'POST', '/api/image-postprocessing/luts'],
  ['postprocess_lut_save', { sourceId, lutId, lutStrength: 0.5 }, 'POST', '/api/image-postprocessing/save'],
  ['postprocess_hdr_capabilities', { environmentId: 'env_one' }, 'GET', '/api/image-postprocessing/hdr-capabilities', { environmentId: 'env_one' }],
  ['postprocess_hdr_save', { sourceId, environmentId: 'env_one', targetNits: 650 }, 'POST', '/api/image-postprocessing/hdr'],
  ['prompt_catalog', {}, 'GET', '/api/prompts/catalog'],
];
for (const [name, input, method, path, query] of mappings) test(`${name} maps only its native route and forwards cancellation`, async () => {
  const http = lookup(), tools = toolsFor(http), controller = new AbortController();
  await invoke(tools, name, input, { signal: controller.signal });
  assert.equal(http.calls.length, 1); const call = http.calls[0];
  assert.equal(call.request.path, path); assert.equal(call.request.method || 'GET', method);
  if (query) assert.deepEqual(call.request.query, query);
  assert.equal(call.options.signal, controller.signal);
  assert.ok(!JSON.stringify(call.request).includes('"library"'));
});

test('selector violations, raw routes, URLs, traversal and unsupported renderer settings fail before HTTP', async () => {
  const http = lookup(), tools = toolsFor(http);
  const invalid = [
    ['model_get', { assetId: '../etc/passwd' }], ['model_get', { assetId: 'model_one', path: '/api/settings' }],
    ['model_get', { assetId: 'model_one', method: 'DELETE' }], ['models_search', { folder: '../private' }],
    ['asset_source_scan', { library: 'model', sourceId: 'source_one', action: 'cancel' }],
    ['asset_sources_register', { library: 'media', paths: ['https://example.com'] }],
    ['asset_sources_register', { library: 'media', paths: ['C:\\Photos'], autoSync: true }],
    ['asset_source_watch', { library: 'media', sourceId: 'source_one', enabled: true, debounceMs: 500 }],
    ['asset_move_review', { items: [{ kind: 'model', assetId: 'm' }, { kind: 'image', assetId: 'i' }], destination: { sourceId: 'source_one' } }],
    ['asset_move_review', { items: [{ kind: 'model', assetId: 'm' }], destination: { sourceId: 'source_one', relativePath: 'C:\\Elsewhere' } }],
    ['asset_delete_review', { items: [{ kind: 'image', assetId: 'i' }], deleteMetadata: true, mode: 'permanent' }],
    ['asset_delete_apply', { reviewId: uuid, nonce: 'a'.repeat(48), mode: 'permanent' }],
    ['model_action_apply', { reviewId: uuid, nonce: 'a'.repeat(64) }],
    ['model_action_review', { modelId: 'm', action: 'rename', targetSourceId: 's' }],
    ['components_register', { folders: [{ path: 'C:\\Models', kind: 'totally-unknown' }] }],
    ['model_provenance_add', { assetId: 'm', url: 'http://huggingface.co/owner/model' }],
    ['model_provenance_add', { assetId: 'm', url: 'https://127.0.0.1/private' }],
    ['model_provenance_add', { assetId: 'm', url: 'https://huggingface.co.evil.test/owner/model' }],
    ['model_provenance_add', { assetId: 'm', url: 'https://user:password@huggingface.co/owner/model' }],
    ['postprocess_source_create', { assetId, dataUrl: 'data:image/png;base64,aA==' }],
    ['postprocess_lut_save', { sourceId, designState: { crop: {} } }],
    ['postprocess_lut_save', { sourceId, crop: { x: 1, y: 1, width: 5, height: 5 } }],
    ['postprocess_lut_save', { sourceId, lutStrength: 2 }],
    ['postprocess_hdr_save', { sourceId, environmentId: 'e', targetNits: 2001 }],
    ['composer_work_save', { kind: 'video', workId: 'w', expectedRevision: 0, title: 'x', snapshot: {} }],
    ['composer_work_save', { kind: 'image', workId: 'w', expectedRevision: 0, title: 'x', snapshot: JSON.parse('{"__proto__":{"polluted":true}}') }],
  ];
  for (const [name, input] of invalid) await assert.rejects(invoke(tools, name, input), undefined, `${name} ${JSON.stringify(input)}`);
  assert.equal(http.calls.length, 0);
});

test('response projection omits credential and binary fields, preserving exact review nonce', async () => {
  const tools = toolsFor({ request: async () => ({ nonce: 'b'.repeat(64), reviewId: uuid, credential: 'secret', apiKey: 'secret', accessToken: 'secret', dataUrl: 'data:image/png', nested: { password: 'secret', status: 'review' } }) });
  const result = await invoke(tools, 'asset_delete_review', { items: [{ kind: 'image', assetId: 'image_one' }], deleteMetadata: false });
  assert.deepEqual(result, { nonce: 'b'.repeat(64), reviewId: uuid, nested: { status: 'review' } });
});

test('approval never misrepresents a fixed native deletion mode or hides a truncated file set', async () => {
  const original = { id: uuid, nonce: 'a'.repeat(64), mode: 'permanent', status: 'review', files: [{ path: 'C:\\private\\selected.mp4', sizeBytes: 10 }] };
  const tools = toolsFor({ request: async () => ({ review: original }) }), tool = tools.get('asset_delete_apply');
  await assert.rejects(tool.prepareApproval({ reviewId: uuid, nonce: original.nonce, mode: 'recycle' }), { statusCode: 409 });
  assert.equal((await tool.prepareApproval({ reviewId: uuid, nonce: original.nonce, mode: 'permanent' })).selectedMode, 'permanent');
  original.mode = null; original.files = Array.from({ length: 201 }, (_, index) => ({ path: `C:\\selected\\${index}.png` }));
  await assert.rejects(tool.prepareApproval({ reviewId: uuid, nonce: original.nonce, mode: 'recycle' }), { statusCode: 413 });
});

async function authoringFixture(t) {
  const dataDir = await ensureDevelopmentDirectory(workspaceRoot, 'app-wide-mcp-2026-10-19', 'tests', randomUUID());
  let works = await createComposerWorksService({ dataDir }), prompts = await createPromptsService({ dataDir });
  let loseReply = false, abortAfterRead;
  const calls = [];
  const http = { async request(request, options = {}) {
    options.signal?.throwIfAborted(); calls.push(structuredClone(request));
    const owner = request.path.startsWith('/api/composer/works/') ? works : prompts;
    const value = await owner.handle({ method: request.method || 'GET', path: request.path, query: new URLSearchParams(request.query || {}), body: request.body });
    if (!value) throw new Error('Unexpected test route ' + request.path);
    if ((request.method || 'GET') === 'GET') abortAfterRead?.();
    if (loseReply && request.method === 'PUT') { loseReply = false; throw new Error('SIMULATED_REPLY_LOSS'); }
    return value.data;
  } };
  t.after(async () => { await works.close(); prompts.close(); const checked = await assertUnlinkedPath(workspaceRoot, dataDir); await rm(checked, { recursive: true, force: true }); });
  return { tools: toolsFor(http), calls, http, loseNextReply() { loseReply = true; }, abortAfterRead(fn) { abortAfterRead = fn; },
    async restart() { await works.close(); prompts.close(); works = await createComposerWorksService({ dataDir }); prompts = await createPromptsService({ dataDir }); } };
}

test('real composer owner: one-work save/open preserves other browser edits and recovers reply loss after restart', async t => {
  const f = await authoringFixture(t);
  await invoke(f.tools, 'composer_work_save', { kind: 'image', workId: 'one', expectedRevision: 0, title: 'User work', snapshot: { draft: { prompt: 'keep me' }, editor: { sourceId: 'source_one' } } });
  await invoke(f.tools, 'composer_work_open', { kind: 'image', workId: 'one', expectedRevision: 1 });
  const input = { kind: 'image', workId: 'two', expectedRevision: 2, title: 'AI work', snapshot: { draft: { prompt: '한국어 이미지' } } };
  f.loseNextReply(); await assert.rejects(invoke(f.tools, 'composer_work_save', input), /SIMULATED_REPLY_LOSS/);
  await f.restart(); const replay = await invoke(f.tools, 'composer_work_save', input);
  assert.equal(replay.unchanged, true); assert.equal(replay.revision, 3);
  const before = f.calls.filter(call => call.method === 'PUT').length;
  await assert.rejects(invoke(f.tools, 'composer_work_save', { ...input, title: 'stale overwrite' }), { statusCode: 409 });
  assert.equal(f.calls.filter(call => call.method === 'PUT').length, before);
  const one = await invoke(f.tools, 'composer_work_get', { kind: 'image', workId: 'one' });
  assert.equal(one.item.snapshot.draft.prompt, 'keep me'); assert.equal(one.active, true);
  const opened = await invoke(f.tools, 'composer_work_open', { kind: 'image', workId: 'two', expectedRevision: 3 });
  assert.deepEqual(opened.openIds, ['one', 'two']); assert.equal(opened.activeId, 'two');
  assert.equal((await invoke(f.tools, 'composer_works_list', { kind: 'image' })).total, 2);
});

test('real composer owner: tombstoned IDs cannot be silently restored by save', async t => {
  const f = await authoringFixture(t);
  await invoke(f.tools, 'composer_work_save', { kind: 'voice', workId: 'one', expectedRevision: 0, title: 'Voice', snapshot: {} });
  const current = await f.http.request({ path: '/api/composer/works/voice' });
  current.state.items[0].deletedAt = new Date().toISOString();
  await f.http.request({ method: 'PUT', path: '/api/composer/works/voice', body: current });
  await assert.rejects(invoke(f.tools, 'composer_work_save', { kind: 'voice', workId: 'one', expectedRevision: 2, title: 'Recovered?', snapshot: {} }), { statusCode: 409 });
  assert.equal((await invoke(f.tools, 'composer_works_list', { kind: 'voice' })).total, 0);
});

test('real work owner rename/duplicate/close/delete keep unrelated work and tombstone exact deletion', async t => {
  const f = await authoringFixture(t);
  await invoke(f.tools, 'composer_work_save', { kind: 'music', workId: 'one', expectedRevision: 0, title: 'Original', snapshot: { draft: { recipeId: 'ace-step-1.5', lyrics: 'hello' } } });
  await invoke(f.tools, 'composer_work_open', { kind: 'music', workId: 'one', expectedRevision: 1 });
  const input = { kind: 'music', workId: 'one', newWorkId: 'two', expectedRevision: 2, title: 'Copy' };
  f.loseNextReply(); await assert.rejects(invoke(f.tools, 'composer_work_duplicate', input), /SIMULATED_REPLY_LOSS/);
  await f.restart(); assert.equal((await invoke(f.tools, 'composer_work_duplicate', input)).unchanged, true);
  const renamed = await invoke(f.tools, 'composer_work_rename', { kind: 'music', workId: 'two', expectedRevision: 3, title: 'Renamed copy' });
  assert.equal(renamed.item.snapshot.draft.recipeId, 'ace-step-1.5');
  const closed = await invoke(f.tools, 'composer_work_close', { kind: 'music', workId: 'one', expectedRevision: 4 });
  assert.deepEqual(closed.openIds, []); assert.equal((await invoke(f.tools, 'composer_work_get', { kind: 'music', workId: 'one' })).item.title, 'Original');
  const removed = await invoke(f.tools, 'composer_work_delete', { kind: 'music', workId: 'two', expectedRevision: 5 });
  assert.equal(removed.removed, true); assert.equal((await invoke(f.tools, 'composer_works_list', { kind: 'music' })).total, 1);
  await f.restart(); assert.equal((await invoke(f.tools, 'composer_work_delete', { kind: 'music', workId: 'two', expectedRevision: 5 })).unchanged, true);
  assert.equal((await invoke(f.tools, 'composer_work_get', { kind: 'music', workId: 'one' })).item.snapshot.draft.lyrics, 'hello');
});

test('abort between authoring read and write never commits an accepted write', async t => {
  const f = await authoringFixture(t), controller = new AbortController();
  f.abortAfterRead(() => controller.abort());
  await assert.rejects(invoke(f.tools, 'composer_work_save', { kind: 'voice', workId: 'one', expectedRevision: 0, title: 'No write', snapshot: {} }, { signal: controller.signal }));
  assert.equal(f.calls.filter(call => call.method === 'PUT').length, 0);
});

test('real prompt owner: exact library/save changes preserve active draft, boards and reference metadata', async t => {
  const f = await authoringFixture(t), initial = await f.http.request({ path: '/api/prompts/state' });
  initial.state.draft = createDraft({ title: '사용자 미완성', positive: 'leave active draft alone' });
  initial.state.boards[0].cards.push({ id: 'card_one', title: 'Keep', content: 'my card', authoring_format: 'natural', tags: [], favorite: false });
  await f.http.request({ method: 'PUT', path: '/api/prompts/state', body: initial });
  const input = { promptId: 'library_one', expectedRevision: 1, title: '조명', text: 'soft window light', tags: ['light'] };
  f.loseNextReply(); await assert.rejects(invoke(f.tools, 'prompt_library_save', input), /SIMULATED_REPLY_LOSS/);
  await f.restart(); const recovered = await invoke(f.tools, 'prompt_library_save', input); assert.equal(recovered.unchanged, true); assert.equal(recovered.revision, 2);
  const saved = await invoke(f.tools, 'prompt_saved_save', { promptId: 'saved_one', expectedRevision: 2, title: '서점', positive: 'a cat in a bookshop', negative: 'blur', tags: ['cat'] });
  assert.equal(composeDraftOutput(saved.item).positive, 'a cat in a bookshop');
  const owner = await f.http.request({ path: '/api/prompts/state' });
  assert.equal(owner.state.draft.title, '사용자 미완성'); assert.equal(owner.state.boards[0].cards[0].content, 'my card');
  owner.state.saved[0].source = 'existing user source';
  await f.http.request({ method: 'PUT', path: '/api/prompts/state', body: owner });
  const update = await invoke(f.tools, 'prompt_saved_save', { promptId: 'saved_one', expectedRevision: 4, title: '서점 수정', positive: 'a sleeping cat', negative: 'blur' });
  assert.equal(update.item.source, 'existing user source'); assert.deepEqual(update.item.tags, ['cat']);
  const search = await invoke(f.tools, 'prompts_search', { query: '서점', includeText: false });
  assert.equal(search.items.length, 1); assert.equal('positive' in search.items[0], false);
  const explicit = await invoke(f.tools, 'prompts_search', { query: '서점', includeText: true });
  assert.equal(explicit.items[0].positive, 'a sleeping cat');
  await assert.rejects(invoke(f.tools, 'prompt_library_save', { ...input, text: 'stale text' }), { statusCode: 409 });
});

test('actual LUT and HDR save owners accept the typed source path and preserve source pixels/provenance', async t => {
  const directory = await ensureDevelopmentDirectory(workspaceRoot, 'app-wide-mcp-2026-10-19', 'tests', randomUUID());
  const original = await sharp({ create: { width: 4, height: 3, channels: 3, background: '#407090' } }).png().toBuffer();
  const images = new Map([[assetId, { buffer: original, name: 'Original.png' }]]);
  const indexImageAsset = async path => { const id = 'image_' + randomUUID(); images.set(id, { name: 'Result.png', buffer: await readFile(path) }); return { assetId: id }; };
  const service = await createImagePostprocessingService({ directory: join(directory, 'store'), outputDirectory: join(directory, 'output'), readGalleryImage: async id => { if (!images.has(id)) throw Error('Missing test image'); return images.get(id); }, indexImageAsset });
  let converted = 0;
  const hdr = await createImagePostprocessingHdr({ postprocessing: service, outputDirectory: join(directory, 'hdr-output'), indexImageAsset,
    hdr: { capabilities: async id => ({ environmentId: id, available: true }), convert: async (environmentId, { buffer, targetNits }) => { converted++; const source = sharp(buffer), metadata = await source.metadata(); return { environmentId, targetNits, promptId: 'test_no_gpu_generation', buffer: await source.clone().avif({ bitdepth: 10 }).toBuffer(), preview: await sharp(buffer).png().toBuffer(), width: metadata.width, height: metadata.height }; } } });
  t.after(async () => { await hdr.close(); await service.close(); await rm(await assertUnlinkedPath(workspaceRoot, directory), { recursive: true, force: true }); });
  const tools = toolsFor({ request: async request => { const parameters = { method: request.method || 'GET', path: request.path, query: new URLSearchParams(request.query || {}), body: request.body }; const response = await hdr.handle(parameters) || await service.handle(parameters); if (!response) throw Error('Unexpected route'); return response.data; } });
  const source = await invoke(tools, 'postprocess_source_create', { assetId });
  const cube = 'LUT_3D_SIZE 2\n' + Array.from({ length: 8 }, (_, n) => [n & 1, n >> 1 & 1, n >> 2 & 1].map(value => 1 - value).join(' ')).join('\n');
  const lut = await invoke(tools, 'postprocess_lut_import', { name: 'Invert.cube', content: cube });
  const saved = await invoke(tools, 'postprocess_lut_save', { sourceId: source.id, lutId: lut.id, lutStrength: 1 });
  assert.notEqual(saved.assetId, assetId); assert.equal(saved.width, 4); assert.equal(saved.height, 3);
  const before = await sharp(original).raw().toBuffer(), after = await sharp(images.get(saved.assetId).buffer).removeAlpha().raw().toBuffer();
  assert.equal(after[0], 255 - before[0]); assert.deepEqual(images.get(assetId).buffer, original);
  const reopened = await invoke(tools, 'postprocess_source_create', { assetId: saved.assetId });
  assert.equal(reopened.originalAssetId, assetId); assert.equal(reopened.sourceAssetId, saved.assetId);
  const hdrResult = await invoke(tools, 'postprocess_hdr_save', { sourceId: reopened.id, environmentId: 'fixture_environment', targetNits: 650 });
  assert.equal(converted, 1); assert.equal(hdrResult.postprocessing.bitDepth, 10); assert.ok(images.has(hdrResult.assetId));
  assert.equal(hdrResult.postprocessing.originalAssetId, assetId); assert.deepEqual(images.get(assetId).buffer, original);
});
