import test from 'node:test';
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createAppCivitaiTools } from '../mcp/app-civitai-tools.mjs';
import { createCivitaiStudioService } from '../backend/civitai-studio.mjs';
import { ensureDevelopmentDirectory, assertUnlinkedPath } from '../tools/development-paths.mjs';

test('new provider tools use fixed exact metadata routes without accepting raw API URLs', async () => {
  const calls = [], tools = createAppCivitaiTools({ request: async value => { calls.push(value); return { items: [] }; } });
  await tools.find(value => value.name === 'awiw_civitai_models_sync').execute({ modelIds: ['model-exact'] });
  assert.deepEqual(calls[0], { method: 'POST', path: '/api/civitai/sync', body: { ids: ['model-exact'] } });
  await tools.find(value => value.name === 'awiw_civitai_preview_prefetch_status').execute({});
  assert.equal(calls[1].path, '/api/civitai/video-prefetch');
  await assert.rejects(tools[0].execute({ modelIds: ['model-exact'], path: '/api/other' }));
  assert.equal(calls.length, 2);
});

test('Studio parameter editing reuses real saved owner and preserves prompts, resources, order and other images', async t => {
  const directory = await ensureDevelopmentDirectory(undefined, 'app-wide-mcp-2026-10-19', 'fixtures', 'studio-' + randomUUID());
  const owner = await createCivitaiStudioService({ dataDir: directory, client: {}, civitai: {},
    galleryProvider: () => ({ detail: async id => ({ id, mediaType: 'image', file: id + '.png', width: 64, height: 32,
      metadata: { positive: 'original ' + id, negative: 'original negative', parameters: [{ label: 'Steps', value: 12 }] } }) }) });
  t.after(async () => { await owner.close(); await assertUnlinkedPath(process.cwd(), directory); await rm(directory, { recursive: true }); });
  const tools = createAppCivitaiTools({ request: async request => {
    const result = await owner.handle({ method: request.method || 'GET', path: request.path, body: request.body || {}, query: new URLSearchParams() });
    assert.ok(result); return result.data;
  } });
  const draft = await owner.operations.createDraft({ kind: 'images', title: 'Test only', imageIds: ['one', 'two'] });
  const read = tools.find(value => value.name.endsWith('_parameters_get'));
  const write = tools.find(value => value.name.endsWith('_parameters_update'));
  const original = await read.execute({ draftId: draft.id, galleryId: 'one' });
  const changed = await write.execute({ draftId: draft.id, galleryId: 'one', revision: original.revision, parameters: { steps: 28, cfgScale: 3.5, seed: 77 } });
  assert.equal(changed.revision, original.revision + 1);
  const result = await owner.operations.getDraft({ draftId: draft.id });
  assert.deepEqual(result.images.map(value => value.galleryId), ['one', 'two']);
  assert.equal(result.images[0].positive, 'original one'); assert.equal(result.images[0].negative, 'original negative');
  assert.deepEqual(result.images[0].resources, draft.images[0].resources); assert.deepEqual(result.images[1], JSON.parse(JSON.stringify(draft.images[1])));
  assert.deepEqual(result.images[0].meta, { steps: 28, cfgScale: 3.5, seed: 77 });
  await assert.rejects(write.execute({ draftId: draft.id, galleryId: 'one', revision: original.revision, parameters: {} }), { statusCode: 409 });
  await assert.rejects(read.execute({ draftId: draft.id, galleryId: 'not-attached' }), { statusCode: 404 });
});
