import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { McpServer } from '@modelcontextprotocol/server';
import { createAppAuthoringTools } from '../mcp/app-authoring-tools.mjs';
import { createAppAssetTools } from '../mcp/app-asset-tools.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';
import { createPromptsService } from '../backend/prompts.mjs';
import { createPromptAiService } from '../backend/prompt-ai.mjs';
import { createPromptReferencesService } from '../backend/prompt-references.mjs';
import { createMusicAiService } from '../backend/music-ai.mjs';
import { createComposerWorksService } from '../backend/composer-works.mjs';
import { createMcpOperations } from '../backend/mcp-operations.mjs';
import { createDraft, parsePrompt } from '../src/prompts-core.js';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';

const toolsFor = http => new Map(createAppAuthoringTools(http).map(item => [item.name.replace('awiw_app_', ''), item]));
const invoke = (tools, name, input = {}) => tools.get(name).execute(input);
const modelIds = ['fixture-writer', 'fixture-reviewer'];
async function fixture(t, { partialPrompt = false, partialMusic = false } = {}) {
  const parent = await ensureDevelopmentDirectory(process.cwd(), 'mcp-composer-management-2026-10-19', 'fixtures');
  const directory = await mkdtemp(join(parent, 'authoring-')), calls = [], preparation = [];
  let selected = [...modelIds], catalogVersion = 'fixture-v1', promptCandidates = 0, musicCandidates = 0;
  const runtime = {
    async status() { return { ready: true, supported: true, status: 'ready', selectedModelIds: selected, defaultModelIds: selected,
      models: modelIds.map((id, index) => ({ id, family: id, name: id, installed: true, bytes: 100 + index, license: 'fixture-only', vision: index ? { installed: true, bytes: 20 } : null })),
      runtime: { id: 'fixture-runtime', version: catalogVersion, bytes: 200, installed: true, platform: 'fixture', failure: { secret: 'never-forward' } }, secret: 'never-forward' }; },
    async setPreferences({ modelIds }) { selected = [...modelIds]; return this.status(); },
    async prepare(input) { preparation.push(input); return this.status(); }, async cancelPreparation() { preparation.push('cancel'); },
    async generate(input) {
      calls.push(input);
      if (input.schema?.properties?.issues) return { summary: 'Fixture preservation check.', issues: [] };
      if (input.schema?.properties?.positive) { if (partialPrompt && ++promptCandidates > 1) throw new Error('A later isolated fixture candidate failed.'); return { positive: 'A blue ceramic cup on a wooden table.', negative: '', summary: 'Fixture complete prompt.' }; }
      if (input.schema?.properties?.lyrics) { if (partialMusic && ++musicCandidates > 1) throw new Error('A later isolated fixture candidate failed.'); return { title: 'Fixture song', style: 'Acoustic pop, gentle vocal, 92 BPM', lyrics: '[Verse]\n창가에 놓인 파란 컵\n작은 햇살 한 모금을 마셔\n\n[Chorus]\n오늘의 노래를 함께 불러', summary: 'A bounded owner fixture lyric.' }; }
      return { prompt: 'A complete image description: a blue ceramic cup on a wooden table, soft daylight, preserving the source subject and colors.' };
    }, async close() {},
  };
  const prompts = await createPromptsService({ dataDir: join(directory, 'prompts') });
  const writer = await createPromptAiService({ dataDir: join(directory, 'writer'), runtime });
  const references = await createPromptReferencesService({ dataDir: join(directory, 'references'), runtime });
  const music = await createMusicAiService({ dataDir: join(directory, 'music'), runtime });
  const works = await createComposerWorksService({ dataDir: join(directory, 'works') });
  const data = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#456abb' } }).webp().toBuffer();
  const requests = [];
  const http = { async request(request, options = {}) {
    requests.push({ method: request.method || 'GET', path: request.path }); options.signal?.throwIfAborted();
    if (request.path === '/api/mcp/assets/preview/image_fixture') return { assetId: 'image_fixture', mediaType: 'image', fileVerified: true, preview: { mimeType: 'image/webp', data: data.toString('base64'), width: 64, height: 48, bytes: data.length } };
    const value = { ...request, method: request.method || 'GET', signal: options.signal };
    for (const owner of [writer, references, music, prompts, works]) { const response = await owner.handle(value); if (response) return response.data; }
    throw new Error('Unexpected fixture route: ' + request.path);
  } };
  t.after(async () => { await Promise.all([writer.close(), references.close(), music.close(), works.close()]); prompts.close(); });
  return { directory, http, tools: toolsFor(http), requests, calls, preparation, prompts, works, setVersion: value => { catalogVersion = value; } };
}
async function settled(read) {
  for (let attempt = 0; attempt < 200; attempt++) { const item = await read(); if (!['queued', 'running'].includes(item.status)) return item; await new Promise(resolve => setTimeout(resolve, 5)); }
  throw new Error('The bounded fixture owner did not settle.');
}
const state = f => f.http.request({ path: '/api/prompts/state' });

test('authoring definitions are fixed named contracts with explicit effects, separate from existing saved/library tools', () => {
  const http = { request() { throw new Error('No I/O during registration'); } }, definitions = createAppAuthoringTools(http);
  const old = new Set(createAppAssetTools(http).map(item => item.name));
  assert.equal(definitions.length, 46); assert.equal(new Set(definitions.map(item => item.name)).size, definitions.length);
  for (const item of definitions) { assert.equal(old.has(item.name), false, item.name); assert.deepEqual(Object.keys(item.appEffect).sort(), ['action', 'confirmation', 'domain', 'summary']); assert.ok(item.inputSchema); }
  for (const name of ['prompt_work_delete', 'prompt_work_restore', 'prompt_board_delete', 'prompt_card_delete', 'prompt_library_delete', 'prompt_work_units_update', 'prompt_ai_runtime_prepare', 'prompt_reference_prepare']) assert.equal(toolsFor(http).get(name).appEffect.confirmation, 'required');
  assert.equal(definitions.some(item => /oauth|permission|credential|director/.test(item.name)), false);
});

test('actual Prompt owner preserves parked identities, unrelated work, inactive variants, disabled units and revision conflicts', async t => {
  const f = await fixture(t), tools = f.tools;
  let first = await invoke(tools, 'prompt_work_create', { workId: 'work_first', expectedRevision: 0, title: 'First', positive: 'A blue cup', authoring_format: 'tags' });
  let current = await state(f), draft = current.state.draft;
  draft.variants.tags.positive = parsePrompt('cup, hidden phrase', 'tags'); draft.variants.tags.positive.units[1].enabled = false;
  draft.variants.tags.positive.units[1].provenance = { sourceType: 'library', sourceId: 'phrase_old', name: 'Retained original', insertedText: 'hidden phrase' };
  await f.http.request({ method: 'PUT', path: '/api/prompts/state', body: { revision: current.revision, state: current.state } });
  current = await state(f);
  const updated = await invoke(tools, 'prompt_work_update', { workId: 'work_first', expectedRevision: current.revision, positive: 'blue cup' });
  assert.equal(updated.draft.variants.tags.positive.units.at(-1).enabled, false);
  assert.equal(updated.draft.variants.tags.positive.units.at(-1).provenance.sourceId, 'phrase_old');
  const hidden = updated.draft.variants.tags.positive.units.at(-1).id;
  first = await invoke(tools, 'prompt_work_create', { workId: 'work_second', expectedRevision: updated.revision, title: 'Second', positive: 'A green landscape.' });
  assert.equal(first.active, true);
  const retained = await invoke(tools, 'prompt_work_get', { workId: 'work_first' }); assert.equal(retained.draft.variants.tags.positive.units.at(-1).id, hidden);
  await assert.rejects(invoke(tools, 'prompt_work_update', { workId: 'work_first', expectedRevision: updated.revision, title: 'Stale overwrite' }), { statusCode: 409 });
  const selected = await invoke(tools, 'prompt_work_select', { workId: 'work_first', expectedRevision: first.revision });
  assert.equal(selected.active, true); assert.equal((await invoke(tools, 'prompt_work_get', { workId: 'work_second' })).draft.title, 'Second');
  const switched = await invoke(tools, 'prompt_work_update', { workId: 'work_first', expectedRevision: selected.revision, authoring_format: 'natural', positive: 'A blue ceramic cup.' });
  assert.equal(switched.draft.variants.tags.positive.units.at(-1).id, hidden);
  assert.equal((await state(f)).state.retainedDrafts[0].id, 'work_second');
});

test('native material/final signatures and complete Saved copies preserve rich Prompt work', async t => {
  const f = await fixture(t), tools = f.tools;
  const created = await invoke(tools, 'prompt_work_create', { workId: 'material_work', expectedRevision: 0, positive: 'A cup.' });
  const selected = [{ id: 'mat_fixture', sourceType: 'lighting', sourceId: 'light_fixture', name: 'Window', text: 'soft window daylight', authoring_format: 'natural', enabled: true }];
  const materials = await invoke(tools, 'prompt_work_materials_set', { workId: 'material_work', expectedRevision: created.revision, materials: selected });
  assert.match(materials.output.positive, /soft window daylight/);
  const final = await invoke(tools, 'prompt_work_finalize', { workId: 'material_work', expectedRevision: materials.revision, text: 'A cup softly lit through a window.' });
  assert.equal(final.finalStale, false);
  const changed = await invoke(tools, 'prompt_work_update', { workId: 'material_work', expectedRevision: final.revision, positive: 'A blue cup.' }); assert.equal(changed.finalStale, true);
  const saved = await invoke(tools, 'prompt_work_save_saved', { workId: 'material_work', promptId: 'saved_fixture', expectedRevision: changed.revision });
  assert.deepEqual(saved.item.materials, selected); assert.equal(saved.item.final.text, final.draft.final.text); assert.equal(saved.item.final.sourceSignature, final.draft.final.sourceSignature);
  await assert.rejects(invoke(tools, 'prompt_work_save_saved', { workId: 'material_work', promptId: 'saved_fixture', expectedRevision: saved.revision }), { statusCode: 409 });
});

test('actual Prompt archive lifecycle restores exact draft and Saved identities without resurrecting stale edits', async t => {
  const f = await fixture(t), tools = f.tools;
  let item = await invoke(tools, 'prompt_work_create', { workId: 'archived_work', expectedRevision: 0, title: 'Keep body', positive: 'Preserved original.' });
  item = await invoke(tools, 'prompt_work_save_saved', { workId: 'archived_work', promptId: 'archived_saved', expectedRevision: item.revision });
  let deleted = await invoke(tools, 'prompt_work_delete', { type: 'draft', workId: 'archived_work', expectedRevision: item.revision }); assert.ok(deleted.metadata.deleted_at);
  assert.equal((await invoke(tools, 'prompt_works_list')).total, 0);
  const archive = await invoke(tools, 'prompt_work_get', { workId: 'archived_work' }); assert.equal(archive.draft.title, 'Keep body');
  await assert.rejects(invoke(tools, 'prompt_work_update', { workId: 'archived_work', expectedRevision: deleted.revision, positive: 'Wrong' }), { statusCode: 409 });
  const restored = await invoke(tools, 'prompt_work_restore', { type: 'draft', workId: 'archived_work', expectedRevision: deleted.revision }); assert.equal(restored.metadata.deleted_at, null); assert.ok(restored.metadata.restored_at);
  assert.equal((await invoke(tools, 'prompt_work_get', { workId: 'archived_work' })).draft.title, 'Keep body');
  deleted = await invoke(tools, 'prompt_work_delete', { type: 'saved', workId: 'archived_saved', expectedRevision: restored.revision });
  const savedRestore = await invoke(tools, 'prompt_work_restore', { type: 'saved', workId: 'archived_saved', expectedRevision: deleted.revision }); assert.equal(savedRestore.metadata.deleted_at, null);
  assert.equal((await state(f)).state.saved[0].title, 'Keep body');
});

test('boards, cards, favorite/tags and portable import share the real revision/merge owner', async t => {
  const f = await fixture(t), tools = f.tools;
  let result = await invoke(tools, 'prompt_board_upsert', { boardId: 'board_fixture', expectedRevision: 0, name: 'Fixture board' });
  result = await invoke(tools, 'prompt_card_upsert', { boardId: 'board_fixture', cardId: 'card_fixture', expectedRevision: result.revision, title: 'A saved idea', content: 'a blue cup', authoring_format: 'tags', color: 'sage' });
  result = await invoke(tools, 'prompt_item_properties_set', { kind: 'card', boardId: 'board_fixture', itemId: 'card_fixture', expectedRevision: result.revision, favorite: true, tags: ['fixture', '한글'] });
  const board = await invoke(tools, 'prompt_boards_list', { boardId: 'board_fixture' }); assert.equal(board.board.cards[0].favorite, true); assert.deepEqual(board.board.cards[0].tags, ['fixture', '한글']);
  const exported = await invoke(tools, 'prompt_portable_export'); assert.equal(exported.format, 'awiw-prompts');
  const document = { schema_version: 1, items: [{ id: 'library_import', title: 'Imported', text: 'An independent exact phrase.', authoring_format: 'natural' }] };
  const imported = await invoke(tools, 'prompt_portable_import', { document }); assert.equal(imported.imported, 1);
  const repeated = await invoke(tools, 'prompt_portable_import', { document }); assert.equal(repeated.alreadyImported, true);
  assert.deepEqual((await invoke(tools, 'prompt_boards_list', { boardId: 'board_fixture' })).board, board.board);
  const removed = await invoke(tools, 'prompt_card_delete', { boardId: 'board_fixture', cardId: 'card_fixture', expectedRevision: repeated.revision }); assert.equal(removed.deleted, true);
  assert.equal((await state(f)).state.library[0].id, 'library_import');
});

test('local AI preparation review binds exact managed catalog metadata before download/installation', async t => {
  const f = await fixture(t), tools = f.tools, prepare = tools.get('prompt_ai_runtime_prepare');
  const review = await invoke(tools, 'prompt_ai_runtime_review', { modelIds });
  assert.deepEqual(review.modelIds, modelIds); assert.equal(review.runtime.id, 'fixture-runtime'); assert.equal(review.packageCodeExecution, true); assert.equal(f.preparation.length, 0);
  assert.equal((await prepare.prepareApproval({ modelIds, expectedReviewDigest: review.reviewDigest })).review.reviewDigest, review.reviewDigest);
  f.setVersion('fixture-v2');
  await assert.rejects(prepare.execute({ modelIds, expectedReviewDigest: review.reviewDigest }), { statusCode: 409 }); assert.equal(f.preparation.length, 0);
  const current = await invoke(tools, 'prompt_ai_runtime_review', { modelIds });
  await prepare.execute({ modelIds, expectedReviewDigest: current.reviewDigest }); assert.deepEqual(f.preparation, [{ modelIds }]);
  const value = await invoke(tools, 'prompt_ai_status'); assert.doesNotMatch(JSON.stringify(value), /never-forward|"secret"|"failure"/);
  const vision = await invoke(tools, 'prompt_reference_review'); assert.equal(vision.vision, modelIds[1]); assert.equal(vision.models[1].vision.bytes, 20);
});

test('owner approval queue will not install a changed local AI catalog target or execute before approval', async t => {
  const f = await fixture(t), review = await invoke(f.tools, 'prompt_ai_runtime_review', { modelIds });
  const queue = await createMcpOperations({ directory: join(f.directory, 'approvals'), getTools: () => [...f.tools.values()] }); t.after(() => queue.close());
  const operationId = '11111111-1111-4111-8111-111111111111';
  const pending = await queue.handle({ method: 'POST', path: '/api/mcp/operations/request', body: { operationId, toolName: 'awiw_app_prompt_ai_runtime_prepare', input: { modelIds, expectedReviewDigest: review.reviewDigest }, connectionLabel: 'Isolated fixture' } });
  assert.equal(pending.data.status, 'pending'); assert.equal(f.preparation.length, 0);
  const details = await queue.handle({ method: 'GET', path: '/api/mcp/operations/' + operationId }); assert.match(JSON.stringify(details.data), /fixture-runtime/);
  f.setVersion('changed-before-owner-approval');
  await queue.handle({ method: 'POST', path: '/api/mcp/operations/' + operationId + '/approve', body: { digest: pending.data.digest } });
  const receipt = await settled(async () => (await queue.handle({ method: 'GET', path: '/api/mcp/operations/' + operationId })).data);
  assert.equal(receipt.status, 'failed'); assert.equal(receipt.error.statusCode, 409); assert.equal(f.preparation.length, 0);
});

test('real local Prompt writer produces a retained run and selected candidate final without replacing the source', async t => {
  const f = await fixture(t), tools = f.tools;
  const work = await invoke(tools, 'prompt_work_create', { workId: 'writer_work', expectedRevision: 0, positive: 'A blue ceramic cup on a wooden table.' });
  const source = await invoke(tools, 'prompt_work_ai_input', { workId: 'writer_work' });
  const started = await invoke(tools, 'prompt_ai_run_start', { kind: 'refine', operation: 'cleanup', positive: source.input.positive, negative: source.input.negative, sourceSignature: source.input.sourceSignature, modelIds });
  const done = await settled(() => invoke(tools, 'prompt_ai_run_get', { runId: started.id })); assert.equal(done.status, 'complete');
  const applied = await invoke(tools, 'prompt_ai_candidate_apply', { workId: 'writer_work', expectedRevision: work.revision, runId: done.id, candidateId: done.candidates[0].id });
  assert.equal(applied.finalStale, false); assert.equal(applied.draft.final.text, done.candidates[0].positive); assert.equal(applied.draft.variants.natural.positive.units[0].text, work.draft.variants.natural.positive.units[0].text);
  const changed = await invoke(tools, 'prompt_work_update', { workId: 'writer_work', expectedRevision: applied.revision, positive: 'A red vase.' });
  await assert.rejects(invoke(tools, 'prompt_ai_candidate_apply', { workId: 'writer_work', expectedRevision: changed.revision, runId: done.id, candidateId: done.candidates[0].id }), { statusCode: 409 });
});

test('actual reference analyzer accepts registered preview, retains reusable source identities and applies exact completed result', async t => {
  const f = await fixture(t), tools = f.tools;
  const work = await invoke(tools, 'prompt_work_create', { workId: 'reference_work', expectedRevision: 0, title: 'Reference work' });
  const started = await invoke(tools, 'prompt_reference_analyze', { images: [{ kind: 'asset', assetId: 'image_fixture' }] });
  const done = await settled(() => invoke(tools, 'prompt_reference_job_get', { analysisId: started.id })); assert.equal(done.status, 'complete'); assert.match(done.sources[0].id, /^reference_/);
  const applied = await invoke(tools, 'prompt_work_reference_apply', { workId: 'reference_work', analysisId: done.id, expectedRevision: work.revision });
  assert.deepEqual(applied.draft.reference.sources, done.sources); assert.equal(applied.draft.reference.prompt, done.prompt);
  assert.doesNotMatch(JSON.stringify(applied), /base64|image\/webp/); assert.ok(f.requests.some(item => item.path === '/api/mcp/assets/preview/image_fixture'));
});

test('actual Music writer candidate updates nested native Music draft and preserves engine/settings/locks/other work', async t => {
  const f = await fixture(t), tools = f.tools, timestamp = new Date().toISOString();
  const snapshot = { draft: { recipeId: 'ace-step-1.5', checkpoint: 'keep-checkpoint', style: 'Locked Korean rock, electric guitar', lyrics: '[Verse]\nOld fixture verse', steps: 12, language: 'ko' }, styleLocked: true, materials: { theme: 'Keep locked theme', locks: { theme: true } }, environmentId: 'keep-environment', engineDrafts: { yue2: { steps: 31 } }, writingAi: { runIds: [] } };
  await f.http.request({ method: 'PUT', path: '/api/composer/works/music', body: { revision: 0, state: { items: [{ id: 'song_work', title: 'Keep work title', snapshot, updatedAt: timestamp }, { id: 'other_work', title: 'Other', snapshot: { draft: { lyrics: 'untouched' } }, updatedAt: timestamp }], openIds: ['other_work'], activeId: 'other_work' } } });
  const started = await invoke(tools, 'music_writing_run_start', { kind: 'refine', style: 'Acoustic pop', lyrics: '[Verse]\nA different original', direction: 'Develop a blue cup song', materials: { language: 'ko' } });
  const done = await settled(() => invoke(tools, 'music_writing_run_get', { runId: started.id })); assert.equal(done.status, 'complete');
  const applied = await invoke(tools, 'music_writing_candidate_apply', { runId: done.id, candidateId: done.candidates[0].id, workId: 'song_work', expectedRevision: 1 });
  assert.equal(applied.committed, true); assert.equal(applied.changedWriting.styleChanged, false);
  const current = await f.http.request({ path: '/api/composer/works/music' }), item = current.state.items.find(item => item.id === 'song_work');
  assert.equal(item.snapshot.draft.lyrics, done.candidates[0].lyrics); assert.equal(item.snapshot.draft.style, snapshot.draft.style); assert.equal(item.snapshot.draft.checkpoint, 'keep-checkpoint'); assert.equal(item.snapshot.draft.steps, 12); assert.equal(item.snapshot.environmentId, 'keep-environment'); assert.deepEqual(item.snapshot.engineDrafts, snapshot.engineDrafts); assert.deepEqual(item.snapshot.materials, snapshot.materials);
  assert.equal(current.state.activeId, 'other_work'); assert.equal(current.state.items.find(item => item.id === 'other_work').snapshot.draft.lyrics, 'untouched'); assert.equal(item.snapshot.lyrics, undefined);
  await assert.rejects(invoke(tools, 'music_writing_candidate_apply', { runId: done.id, candidateId: done.candidates[0].id, workId: 'song_work', expectedRevision: 1 }), { statusCode: 409 });
});

test('strict named schemas reject caller routes, arbitrary URL images, unknown permissions and malformed IDs before any owner write', async t => {
  const f = await fixture(t), before = (await state(f)).revision;
  for (const [name, input] of [['prompt_work_create', { workId: 'new', expectedRevision: before, path: '/api/ai-connections/openai/tool-permissions' }], ['prompt_reference_analyze', { images: [{ kind: 'upload', name: 'remote.png', dataUrl: 'https://example.org/image.png' }] }], ['prompt_ai_runtime_prepare', { modelIds, expectedReviewDigest: 'a'.repeat(64), command: 'download.exe' }], ['prompt_ai_run_get', { runId: '../escape' }]]) await assert.rejects(invoke(f.tools, name, input));
  assert.equal((await state(f)).revision, before); assert.equal(f.preparation.length, 0);
});

test('real SDK tools/list and call reach isolated native Prompt owner, preserve strict schemas and hide approval hooks', async t => {
  const f = await fixture(t), server = new McpServer({ name: 'isolated-authoring-fixture', version: '1.0.0' });
  for (const tool of f.tools.values()) server.registerTool(tool.name, { title: tool.title, description: tool.description, inputSchema: tool.inputSchema, annotations: tool.annotations }, async input => { const value = await tool.execute(input); return { content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value }; });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair(); const client = new Client({ name: 'authoring-fixture-client', version: '1.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]); t.after(async () => { await client.close(); await server.close(); });
  const listed = await client.listTools(); assert.equal(listed.tools.length, 46); assert.equal(listed.tools.some(item => 'prepareApproval' in item || 'appEffect' in item), false);
  const created = await client.callTool({ name: 'awiw_app_prompt_work_create', arguments: { workId: 'sdk_work', expectedRevision: 0, title: 'SDK fixture', positive: 'A blue cup.' } }); assert.equal(created.isError, undefined); assert.equal(created.structuredContent.workId, 'sdk_work');
  const read = await client.callTool({ name: 'awiw_app_prompt_work_get', arguments: { workId: 'sdk_work' } }); assert.equal(read.structuredContent.draft.title, 'SDK fixture'); assert.equal((await state(f)).revision, 1);
  const invalid = await client.callTool({ name: 'awiw_app_prompt_work_update', arguments: { workId: 'sdk_work', expectedRevision: 1, title: 'Not allowed', method: 'DELETE' } }); assert.equal(invalid.isError, true); assert.equal((await state(f)).revision, 1);
});

test('large native Prompt work and export remain complete through bounded HTTP and MCP document chunks', async t => {
  const f = await fixture(t), initial = await state(f), large = '큰 장면을 유지해요. '.repeat(18000);
  initial.state.draft = createDraft({ title: 'Large native work', positive: large });
  initial.state.workMetadata = { currentId: 'large_work', rows: [{ type: 'draft', id: 'large_work', saveKind: 'manual', updated_at: new Date().toISOString(), deleted_at: null, restored_at: null }] };
  initial.state.draft.variants.tags = { positive: parsePrompt(large, 'natural'), negative: parsePrompt('', 'tags') }; initial.state.draft.variants.tags.positive.format = 'tags';
  await f.prompts.handle({ method: 'PUT', path: '/api/prompts/state', body: { revision: 0, state: initial.state } });
  const serializedSizes = [], client = createAwiwHttpClient({ maxResponseBytes: 1_000_000, fetchImpl: async (url, init) => {
    const address = new URL(url), response = await f.prompts.handle({ method: init.method || 'GET', path: address.pathname, query: address.searchParams, body: init.body ? JSON.parse(init.body) : undefined });
    const body = JSON.stringify(response.data); serializedSizes.push(Buffer.byteLength(body)); return new Response(body, { headers: { 'content-type': 'application/json' } });
  } }); t.after(() => client.close());
  const tools = toolsFor(client), metadata = await invoke(tools, 'prompt_work_get', { workId: 'large_work' });
  assert.equal(metadata.contentOmitted, true); assert.equal(metadata.documentRead.document, 'work'); assert.ok(Buffer.byteLength(JSON.stringify(metadata)) < 512000);
  let first, content = '', offset = 0;
  do {
    const part = await invoke(tools, 'prompt_document_read', { document: 'work', workId: 'large_work', offset, ...(first ? { expectedDigest: first.documentDigest } : {}) });
    first ||= part; assert.ok(Buffer.byteLength(JSON.stringify({ data: part })) < 512000); content += part.text; offset = part.nextOffset;
  } while (offset !== null);
  assert.equal(JSON.parse(content).draft.variants.natural.positive.units[0].text, large);
  assert.equal(JSON.parse(content).draft.variants.tags.positive.units[0].text, large);
  const exported = await invoke(tools, 'prompt_portable_export'); assert.equal(exported.contentOmitted, true); assert.ok(exported.totalBytes > 1_000_000);
  let exportedText = '', exportPart;
  do { exportPart = await invoke(tools, 'prompt_document_read', { document: 'export', offset: exportedText.length, expectedDigest: exported.documentDigest }); exportedText += exportPart.text; } while (exportPart.nextOffset !== null);
  const native = JSON.parse(exportedText); assert.equal(native.format, 'awiw-prompts'); assert.equal(native.state.draft.variants.natural.positive.units[0].text, large);
  const updated = await invoke(tools, 'prompt_work_update', { workId: 'large_work', expectedRevision: metadata.revision, title: 'Updated large work' }); assert.equal(updated.title, 'Updated large work'); assert.equal(updated.contentOmitted, true);
  await assert.rejects(invoke(tools, 'prompt_document_read', { document: 'work', workId: 'large_work', offset: 100, expectedDigest: first.documentDigest }), { statusCode: 409 });
  assert.ok(serializedSizes.every(bytes => bytes < 1_000_000));
  await assert.rejects(f.prompts.handle({ method: 'GET', path: '/api/prompts/mcp/state-chunk', query: { offset: 100, expectedRevision: 1 } }), { statusCode: 409 });
});

test('import reports actual MCP byte limit and refuses oversized requests before native writes', async t => {
  const f = await fixture(t), importTool = f.tools.get('prompt_portable_import');
  assert.match(importTool.description, /3,000,000/); assert.match(importTool.description, /10 MiB/);
  const document = { schema_version: 1, items: Array.from({ length: 5 }, (_, index) => ({ id: 'large_' + index, title: 'Native text', text: '큰'.repeat(250000), authoring_format: 'natural' })) };
  assert.ok(Buffer.byteLength(JSON.stringify(document)) > 3_000_000);
  await assert.rejects(importTool.execute({ document })); assert.equal((await state(f)).revision, 0);
});

test('native-size Prompt collection edits and large Saved copies send small guarded deltas, not whole state', async t => {
  const f = await fixture(t), initial = await state(f), original = '한'.repeat(250000);
  initial.state.draft = createDraft({ title: 'Large unchanged source', positive: original, negative: original });
  initial.state.draft.variants.tags = { positive: { ...parsePrompt(original), format: 'tags' }, negative: { ...parsePrompt(original), format: 'tags' } };
  initial.state.workMetadata = { currentId: 'large_patch', rows: [{ type: 'draft', id: 'large_patch', saveKind: 'manual', updated_at: new Date().toISOString(), deleted_at: null, restored_at: null }] };
  initial.state.library = Array.from({ length: 2 }, (_, index) => ({ id: 'keep_large_' + index, title: 'Keep unrelated native phrase', text: original, authoring_format: 'natural', tags: [], favorite: false, updated_at: new Date().toISOString() }));
  assert.ok(Buffer.byteLength(JSON.stringify(initial.state)) > 3_500_000);
  await f.prompts.handle({ method: 'PUT', path: '/api/prompts/state', body: { revision: 0, state: initial.state } });
  const writes = [], client = createAwiwHttpClient({ fetchImpl: async (url, init) => {
    const address = new URL(url); if (init.body) writes.push({ method: init.method, path: address.pathname, body: JSON.parse(init.body), bytes: Buffer.byteLength(init.body) });
    try { const result = await f.prompts.handle({ method: init.method || 'GET', path: address.pathname, query: address.searchParams, body: init.body ? JSON.parse(init.body) : undefined }); return new Response(JSON.stringify(result.data), { headers: { 'content-type': 'application/json' } }); }
    catch (error) { return new Response(JSON.stringify({ error: error.message }), { status: error.statusCode || 500, headers: { 'content-type': 'application/json' } }); }
  } }); t.after(() => client.close());
  const tools = toolsFor(client), updated = await invoke(tools, 'prompt_work_update', { workId: 'large_patch', expectedRevision: 1, title: 'Changed exact title' }); assert.equal(updated.title, 'Changed exact title');
  const saved = await invoke(tools, 'prompt_work_save_saved', { workId: 'large_patch', promptId: 'large_saved', expectedRevision: updated.revision }); assert.equal(saved.item.id, 'large_saved');
  assert.ok(writes.every(request => request.path === '/api/prompts/mcp/state' && request.method === 'PATCH' && request.bytes < 16000));
  assert.ok(writes.at(-1).body.patches.some(patch => patch.from?.length));
  const confirmed = await state(f); assert.equal(confirmed.state.saved[0].variants.tags.negative.units[0].text, original); assert.equal(confirmed.state.library[1].text, original); assert.equal(confirmed.state.draft.variants.natural.positive.units[0].text, original);
  assert.ok(Buffer.byteLength(JSON.stringify(confirmed.state)) > 6_000_000);
});

test('Prompt guarded delta owner rejects stale revision, global/prototype paths, string indexes, unknown fields and invalid native state atomically', async t => {
  const f = await fixture(t), before = await state(f), patch = changes => f.prompts.handle({ method: 'PATCH', path: '/api/prompts/mcp/state', body: { revision: before.revision, patches: changes } });
  for (const address of [['settings', 'apiKey'], ['draft', '__proto__'], ['boards', '0', 'name'], ['boards', 99, 'name'], ['draft', 'notANativeField']]) await assert.rejects(patch([{ op: 'add', path: address, value: 'unsafe' }]), { statusCode: 400 });
  await assert.rejects(patch([{ op: 'replace', path: ['draft', 'authoring_format'], value: 'unknown-model' }]), { statusCode: 400 });
  await assert.rejects(patch([{ op: 'add', path: ['draft', 'title'], from: ['configuration', 'apiKey'] }]), { statusCode: 400 });
  const poisoned = JSON.parse('{"op":"add","path":["draft","reference"],"value":{"__proto__":{"polluted":true}}}'); await assert.rejects(patch([poisoned]), { statusCode: 400 });
  assert.deepEqual(await state(f), before); assert.equal({}.polluted, undefined);
  await f.prompts.handle({ method: 'PATCH', path: '/api/prompts/mcp/state', body: { revision: before.revision, patches: [{ op: 'replace', path: ['draft', 'title'], value: 'Current revision' }] } });
  await assert.rejects(patch([{ op: 'replace', path: ['draft', 'title'], value: 'Stale writer' }]), { statusCode: 409 }); assert.equal((await state(f)).state.draft.title, 'Current revision');
});

test('Music candidate patch preserves a large native collection without transferring unrelated snapshots', async t => {
  const f = await fixture(t), stamp = new Date().toISOString(), original = '큰'.repeat(1200000);
  await f.works.handle({ method: 'PUT', path: '/api/composer/works/music', body: { revision: 0, state: { items: [{ id: 'large_song', title: 'Large work', snapshot: { draft: { recipeId: 'yue2', lyrics: '[Verse]\nPrior', style: 'Gentle rock', steps: 31 }, irrelevantPreservedData: original, styleLocked: false, sound: { version: 2, preset: 'custom', customStyle: 'Gentle rock', vocalist: 'male', locks: { vocalist: true } } }, updatedAt: stamp }, { id: 'untouched_song', title: 'Unrelated', snapshot: { original }, updatedAt: stamp }], openIds: ['untouched_song'], activeId: 'untouched_song' } } });
  const run = await invoke(f.tools, 'music_writing_run_start', { kind: 'refine', style: 'Gentle rock', lyrics: '[Verse]\nPrior', direction: 'Develop this into a song.', materials: { language: 'ko' } });
  const done = await settled(() => invoke(f.tools, 'music_writing_run_get', { runId: run.id })); assert.equal(done.status, 'complete');
  const transfers = [], http = createAwiwHttpClient({ fetchImpl: async (url, init) => {
    const address = new URL(url); transfers.push({ method: init.method || 'GET', path: address.pathname, bodyBytes: Buffer.byteLength(init.body || '') });
    try { const result = await f.http.request({ method: init.method || 'GET', path: address.pathname, query: address.searchParams, body: init.body ? JSON.parse(init.body) : undefined }); const body = JSON.stringify(result); assert.ok(Buffer.byteLength(body) < 1_000_000); return new Response(body, { headers: { 'content-type': 'application/json' } }); }
    catch (error) { return new Response(JSON.stringify({ error: error.message }), { status: error.statusCode || 500, headers: { 'content-type': 'application/json' } }); }
  } }); t.after(() => http.close());
  const receipt = await invoke(toolsFor(http), 'music_writing_candidate_apply', { runId: done.id, candidateId: done.candidates[0].id, workId: 'large_song', expectedRevision: 1 }); assert.equal(receipt.committed, true);
  assert.equal(transfers.some(item => item.path === '/api/composer/works/music'), false); assert.ok(transfers.find(item => item.method === 'PATCH').bodyBytes < 20000);
  const current = (await f.works.handle({ method: 'GET', path: '/api/composer/works/music' })).data, song = current.state.items.find(item => item.id === 'large_song');
  assert.equal(song.snapshot.irrelevantPreservedData, original); assert.equal(song.snapshot.draft.steps, 31); assert.equal(song.snapshot.draft.lyrics, done.candidates[0].lyrics); assert.equal(song.snapshot.sound.vocalist, 'male'); assert.equal(current.state.items[1].snapshot.original, original); assert.equal(current.state.activeId, 'untouched_song');
  for (const bad of [[{ op: 'replace', path: ['id'], value: 'retarget' }], [{ op: 'replace', path: ['snapshot', 'draft', 'recipeId'], value: 'ace-step-1.5' }], [{ op: 'replace', path: ['snapshot', '__proto__'], value: {} }]]) await assert.rejects(f.works.handle({ method: 'PATCH', path: '/api/composer/works/music/mcp/work', body: { revision: 2, workId: 'large_song', patches: bad } }), { statusCode: 400 });
  assert.equal((await f.works.handle({ method: 'GET', path: '/api/composer/works/music' })).data.revision, 2);
});

test('ready candidates from partial native writing runs remain selectable without applying failed candidates', async t => {
  const f = await fixture(t, { partialPrompt: true, partialMusic: true }), work = await invoke(f.tools, 'prompt_work_create', { workId: 'partial_prompt', expectedRevision: 0, positive: 'Preserve this source.' });
  const prompt = await invoke(f.tools, 'prompt_ai_run_start', { kind: 'draft', topic: 'A blue ceramic cup on a wooden table.', modelIds });
  const done = await settled(() => invoke(f.tools, 'prompt_ai_run_get', { runId: prompt.id })); assert.equal(done.status, 'partial');
  const ready = done.candidates.find(candidate => candidate.status === 'ready'), failed = done.candidates.find(candidate => candidate.status !== 'ready');
  await assert.rejects(invoke(f.tools, 'prompt_ai_candidate_apply', { workId: 'partial_prompt', expectedRevision: work.revision, runId: done.id, candidateId: failed.id }), { statusCode: 409 });
  const applied = await invoke(f.tools, 'prompt_ai_candidate_apply', { workId: 'partial_prompt', expectedRevision: work.revision, runId: done.id, candidateId: ready.id }); assert.equal(applied.draft.final.text, ready.positive);
  await f.works.handle({ method: 'PUT', path: '/api/composer/works/music', body: { revision: 0, state: { items: [{ id: 'partial_song', title: 'Keep native partial results', snapshot: { draft: { recipeId: 'yue2', style: 'Keep locked style', lyrics: 'Prior source' }, styleLocked: true }, updatedAt: new Date().toISOString() }], openIds: [], activeId: '' } } });
  const song = await invoke(f.tools, 'music_writing_run_start', { kind: 'draft', style: 'Acoustic pop', direction: 'A blue cup song', materials: { language: 'ko' } });
  const music = await settled(() => invoke(f.tools, 'music_writing_run_get', { runId: song.id })); assert.equal(music.status, 'partial');
  const saved = await invoke(f.tools, 'music_writing_candidate_apply', { workId: 'partial_song', expectedRevision: 1, runId: music.id, candidateId: music.candidates.find(candidate => candidate.status === 'ready').id }); assert.equal(saved.committed, true);
});
