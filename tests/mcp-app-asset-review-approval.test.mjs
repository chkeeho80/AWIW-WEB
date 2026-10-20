import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createLibrary } from '../backend/library.mjs';
import { createAssetDeletionsService } from '../backend/asset-deletions.mjs';
import { createAssetMovesService } from '../backend/asset-moves.mjs';
import { createModelActionsService } from '../backend/model-actions.mjs';
import { createAppAssetTools } from '../mcp/app-asset-tools.mjs';
import { ensureDevelopmentDirectory, assertUnlinkedPath, workspaceRoot } from '../tools/development-paths.mjs';

async function fixture(t) {
  const directory = await ensureDevelopmentDirectory(workspaceRoot, 'app-wide-mcp-2026-10-19', 'tests', randomUUID());
  const dataDir = join(directory, 'data'), folder = join(directory, 'models'), target = join(directory, 'destination');
  await mkdir(folder); await mkdir(target);
  const header = Buffer.from(JSON.stringify({ __metadata__: { 'modelspec.architecture': 'stable-diffusion-xl-v1-base' }, weight: { dtype: 'F16', shape: [1], data_offsets: [0, 2] } }));
  const size = Buffer.alloc(8); size.writeBigUInt64LE(BigInt(header.length));
  const bytes = Buffer.concat([size, header, Buffer.from([4, 2])]), filename = join(folder, 'Fixture.safetensors');
  await writeFile(filename, bytes);
  const library = await createLibrary({ dataDir });
  const source = await library.addSource(folder), destination = await library.addSource(target);
  for (const sourceId of [source.id, destination.id]) {
    await library.scanSource(sourceId);
    const until = Date.now() + 10000;
    while (library.listSources().find(row => row.id === sourceId).status === 'scanning' && Date.now() < until) await delay(10);
    assert.equal(library.listSources().find(row => row.id === sourceId).status, 'ready');
  }
  const model = library.listModels().items[0]; let now = Date.now();
  const deletions = await createAssetDeletionsService({ dataDir, library, gallery: library, clock: () => now });
  const moves = await createAssetMovesService({ dataDir, library, gallery: library, clock: () => now });
  const actions = await createModelActionsService({ dataDir, library });
  const calls = [];
  const http = { async request(request, { signal } = {}) {
    signal?.throwIfAborted(); calls.push(structuredClone(request));
    const owner = request.path.startsWith('/api/asset-deletions/') ? deletions : request.path.startsWith('/api/asset-moves/') ? moves : actions;
    const value = await owner.handle({ method: request.method || 'GET', path: request.path, body: request.body, query: new URLSearchParams(request.query || {}) });
    if (!value) throw Error('Unexpected test review route'); return value.data;
  } };
  const tools = new Map(createAppAssetTools(http).map(tool => [tool.name.replace('awiw_app_', ''), tool]));
  t.after(async () => { await actions.close(); await moves.close(); await deletions.close(); await library.close(); await rm(await assertUnlinkedPath(workspaceRoot, directory), { recursive: true, force: true }); });
  return { calls, tools, filename, bytes, http, model, destination, expire: () => { now += 600001; } };
}

test('exact pending review reads show stable files/destinations and match native nonce before approval', async t => {
  const f = await fixture(t);
  const cases = [
    ['asset_delete_review', { items: [{ kind: 'model', assetId: f.model.id }], deleteMetadata: true }, 'asset_delete_apply', 'asset-deletions'],
    ['asset_move_review', { items: [{ kind: 'model', assetId: f.model.id }], destination: { sourceId: f.destination.id } }, 'asset_move_apply', 'asset-moves'],
    ['model_action_review', { modelId: f.model.id, action: 'rename', newName: 'Renamed' }, 'model_action_apply', 'model-actions'],
  ];
  for (const [reviewName, selection, applyName, location] of cases) {
    const { review } = await f.tools.get(reviewName).execute(selection);
    const input = { reviewId: review.id, nonce: review.nonce, ...(applyName === 'asset_delete_apply' ? { mode: 'permanent' } : {}) };
    const tool = f.tools.get(applyName), before = f.calls.length;
    const first = await tool.prepareApproval(input), second = await tool.prepareApproval(input);
    assert.deepEqual(first, second); assert.equal(first.review.id, review.id); assert.ok(first.review.files.length);
    assert.equal(first.review.files[0].path || first.review.files[0].from, f.filename);
    assert.equal('nonce' in first.review, false);
    if (location === 'asset-deletions') { assert.equal(first.selectedMode, 'permanent'); assert.equal(first.review.deleteMetadata, true); }
    if (location === 'asset-moves') assert.equal(first.review.destination.sourceId, f.destination.id);
    if (location === 'model-actions') assert.match(first.review.files[0].to, /Renamed\.safetensors$/);
    assert.ok(f.calls.slice(before).every(call => (call.method || 'GET') === 'GET'));
    await assert.rejects(tool.prepareApproval({ ...input, nonce: '0'.repeat(review.nonce.length) }), { statusCode: 403 });
    await assert.rejects(f.http.request({ path: `/api/${location}/reviews/${randomUUID()}` }), { statusCode: 404 });
  }
  assert.deepEqual(await readFile(f.filename), f.bytes);
  assert.equal(f.calls.some(call => call.path.endsWith('/apply')), false);
});

test('expired owner reviews fail 409 and cannot be converted to a new approval display', async t => {
  const f = await fixture(t);
  const deletion = (await f.tools.get('asset_delete_review').execute({ items: [{ kind: 'model', assetId: f.model.id }], deleteMetadata: false })).review;
  const move = (await f.tools.get('asset_move_review').execute({ items: [{ kind: 'model', assetId: f.model.id }], destination: { sourceId: f.destination.id } })).review;
  const action = (await f.tools.get('model_action_review').execute({ modelId: f.model.id, action: 'rename', newName: 'Other' })).review;
  f.expire();
  await assert.rejects(f.tools.get('asset_delete_apply').prepareApproval({ reviewId: deletion.id, nonce: deletion.nonce, mode: 'recycle' }), { statusCode: 409 });
  await assert.rejects(f.tools.get('asset_move_apply').prepareApproval({ reviewId: move.id, nonce: move.nonce }), { statusCode: 409 });
  const original = Date.now;
  try { Date.now = () => Date.parse(action.expiresAt) + 1; await assert.rejects(f.tools.get('model_action_apply').prepareApproval({ reviewId: action.id, nonce: action.nonce }), { statusCode: 409 }); }
  finally { Date.now = original; }
  assert.deepEqual(await readFile(f.filename), f.bytes);
  assert.equal(f.calls.some(call => call.path.endsWith('/apply')), false);
});
